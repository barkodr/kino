// Who's watching, profile editing, PIN pad, joint profiles, admin sign in.
import { $, $$, TV, app, esc } from "./util.js";
import { AV, avatar, ic, pav } from "./icons.js";
import { ME, S, hooks, isAdmin } from "./state.js";
import { closeSheet, confirmSheet, sheet, toast } from "./ui.js";
import { api } from "./api.js";
import { searchField, wireSearch } from "./searchfield.js";
import { stopPoll } from "./poll.js";


// ---------------------------------------------------------- admin sign in
export function adminLogin(then) {
  const s = sheet(`<form id="adminForm" autocomplete="on">
      <div class="sheet-icon">${ic("lock")}</div>
      <h2>Admin Sign In</h2>
      <p class="secondary">For the sync, server and settings. Watching doesn't need this.</p>
      <label class="field"><span class="sr">Username</span><input name="username" autocomplete="username" placeholder="Username" required autocapitalize="none" spellcheck="false"></label>
      <label class="field"><span class="sr">Password</span><input name="password" type="password" autocomplete="current-password" placeholder="Password" required></label>
      <div class="form-err" id="adminErr" role="alert"></div>
      <div class="actions end"><button type="button" class="btn secondary small" data-close>Cancel</button><button class="btn primary small" type="submit">Sign In</button></div>
      </form>`);
  const f = $("#adminForm", s.el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = f.querySelector("[type=submit]");
    btn.disabled = true;
    try {
      const r = await api("/api/admin/login", { username: f.username.value, password: f.password.value });
      ME.admin = r.admin;
      s.close();
      toast(`Signed in as ${r.admin}`);
      then && then();
    } catch (er) {
      $("#adminErr", s.el).textContent = er.message;
      btn.disabled = false;
      f.password.value = "";
      f.password.focus();
    }
  };
}

// ---------------------------------------------------------- who's watching
export async function pageProfiles(manage) {
  stopPoll();
  document.body.classList.remove("with-side");
  window.onscroll = null;
  const n = S.ROUTE_N;
  const r = await api("/api/profiles");
  if (n !== S.ROUTE_N) return;
  ME.admin = r.admin;
  const tile = (p) => `<button class="who-tile ${p.members ? "joint" : ""}" data-pid="${p.id}" aria-label="${manage ? "Edit" : "Watch as"} ${esc(p.name)}">
          <span class="who-av">${pav(p, "lg")}${manage ? `<span class="who-edit">${ic("pencil")}</span>` : ""}${p.kids ? `<span class="who-kids">Kids</span>` : ""}${p.locked && !manage ? `<span class="who-lock">${ic("lock")}</span>` : ""}</span>
          <span class="who-name">${esc(p.name)}</span></button>`;
  const loose = r.profiles.filter((p) => !p.folder);
  const singles = r.profiles.filter((p) => !p.members);
  // A folder is one tile that looks like an ios folder, with up to 4 of its profiles inside. Opening it shows them all
  const folderTile = (f) => {
    const ps = r.profiles.filter((p) => p.folder === f);
    return `<button class="who-tile folder" data-folder="${esc(f)}" aria-label="Open the ${esc(f)} folder, ${ps.length} profile${ps.length === 1 ? "" : "s"}">
        <span class="who-av"><span class="fold-ic">${ps.slice(0, 4).map((p) => `<span class="fold-cell">${pav(p)}</span>`).join("")}</span>${ps.length > 4 ? `<span class="fold-count">+${ps.length - 4}</span>` : ""}</span>
        <span class="who-name">${esc(f)}</span></button>`;
  };
  const extra = (!!ME.admin ? `<button class="who-tile add" id="addProfile" aria-label="Add a profile"><span class="who-av"><span class="av lg addav">${ic("plus")}</span></span><span class="who-name">Add Profile</span></button>`
    : manage ? "" : `<button class="who-tile add" id="askProfile" aria-label="Ask for your own profile"><span class="who-av"><span class="av lg addav">${ic("plus")}</span></span><span class="who-name">Ask for a Profile</span></button>`)
    + (!manage && singles.length > 1 ? `<button class="who-tile add" id="jointProfile" aria-label="Watch together, join two profiles"><span class="who-av"><span class="av lg addav">${ic("people")}</span></span><span class="who-name">Watch Together</span></button>` : "");
  app.innerHTML = `<main class="who">
      <h1 class="who-title">${manage ? "Manage Profiles" : "Who's Watching?"}</h1>
      <div class="who-grid ${manage ? "managing" : ""}">${loose.map(tile).join("")}${r.folders.map(folderTile).join("")}${extra}</div>
      <div class="who-actions">${manage ? `<button class="btn primary" id="doneManage">Done</button>` : ME.admin ? `<button class="btn outline" id="manageBtn">Manage Profiles</button>` : ""}</div>
    </main>`;
  // from is the folder it was opened out of, so cancelling a code puts you back in the folder
  const pick = async (p, from) => {
    if (manage) return editProfile(p, () => pageProfiles(true), r.folders);
    let res;
    if (p.locked) {
      const who = p.members ? p.members.map((m) => m.name).join("'s or ") + "'s" : p.name + "'s";
      res = await pinPad(`Enter ${who} Code`, (code) => api(`/api/profiles/${p.id}/select`, { pin: code }));
      if (!res) return from && openFolder(from);
    } else res = await api(`/api/profiles/${p.id}/select`, {});
    closeSheet();
    ME.profile = res.profile; ME.features = null;
    // Admin belongs to one profile, so what is admin has to be asked again after switching
    try { ME.admin = (await api("/api/me")).admin || null; } catch (_) {}
    location.hash = "#/home";
    if (location.hash === "#/home") hooks.route();
  };
  const openFolder = (f) => {
    const ps = r.profiles.filter((p) => p.folder === f);
    const s = sheet(`<h2 class="fold-title">${esc(f)}</h2>
        <div class="who-grid fold-grid ${manage ? "managing" : ""}">${ps.map(tile).join("")}</div>
        ${manage && ME.admin ? `<div class="fold-rename"><label class="field grow"><span class="sr">Folder name</span><input id="fRen" maxlength="24" value="${esc(f)}"></label><button class="btn secondary small" id="fRenGo">Rename Folder</button></div><div class="form-err" id="fRenErr" role="alert"></div>` : ""}
        <div class="actions end"><button class="btn secondary small" data-close>Close</button></div>`);
    $$(".who-tile[data-pid]", s.el).forEach((b) => (b.onclick = () => pick(r.profiles.find((x) => x.id === Number(b.dataset.pid)), f)));
    const rn = $("#fRenGo", s.el);
    if (rn) rn.onclick = async () => {
      try { await api("/api/admin/folders", { old: f, new: $("#fRen", s.el).value }, "PUT"); s.close(); pageProfiles(true); }
      catch (e) { $("#fRenErr", s.el).textContent = e.message; }
    };
  };
  $$(".who-tile[data-pid]", app).forEach((b) => (b.onclick = () => pick(r.profiles.find((x) => x.id === Number(b.dataset.pid)))));
  $$(".who-tile[data-folder]", app).forEach((b) => (b.onclick = () => openFolder(b.dataset.folder)));
  const add = $("#addProfile"); if (add) add.onclick = () => editProfile(null, () => pageProfiles(manage), r.folders);
  const ask = $("#askProfile"); if (ask) ask.onclick = () => askProfile();
  const jp = $("#jointProfile"); if (jp) jp.onclick = () => jointSheet(r);
  const mb = $("#manageBtn"); if (mb) mb.onclick = () => pageProfiles(true);
  const dm = $("#doneManage"); if (dm) dm.onclick = () => pageProfiles(false);
  // A ring on the first profile helps a remote or a keyboard. On a touch screen it looked like that profile was already picked
  const first = $(".who-tile"); if (first && (TV || !matchMedia("(pointer: coarse)").matches)) first.focus();
  fitWho();
}

// Watch Together: two people pick there profiles and get a joint one like "Tina & Trevor". Locked ones need there own
// code, so nobody can join someone elses profile without them
function jointSheet(r, pre = {}) {
  const singles = r.profiles.filter((p) => !p.members);
  let picked = (pre.picked || []).filter((id) => singles.some((p) => p.id === id));
  const byId = (id) => singles.find((p) => p.id === id);
  const s = sheet(`<h2>Watch Together</h2>
      <p class="secondary">Pick the two people watching. You get a joint profile that knows what both of you like.</p>
      <div class="jp-grid" role="group" aria-label="Who's watching together">${singles.map((p) => `<button class="jp-pick" data-jp="${p.id}" aria-pressed="false">${pav(p, "md")}<span>${esc(p.name)}</span>${p.locked ? `<span class="jp-lock">${ic("lock")}</span>` : ""}</button>`).join("")}</div>
      <div class="jp-preview" id="jpPreview" hidden></div>
      <div class="jp-warn" role="note">
        <b>${ic("info")} What joining shares</b>
        <ul>
          <li>The joint profile sees both of your watch history, ratings, My List and interests, and recommends from all of it.</li>
          <li>Anything watched on it is saved to both of your own profiles too.</li>
          <li>Removing something from its history or My List removes it for both of you.</li>
          <li>Anyone who opens it can see both histories. If either of you has a code, either code opens it.</li>
          <li>If one of you is a kids profile, the joint profile is a kids profile too.</li>
          <li>You can split it any time from its Settings, your own profiles keep everything.</li>
        </ul>
      </div>
      <div class="form-err" id="jpErr" role="alert">${esc(pre.err || "")}</div>
      <div class="actions end"><button class="btn secondary small" data-close>Cancel</button><button class="btn primary small" id="jpGo" disabled>${ic("people")} Join Profiles</button></div>`, { wide: true });
  const draw = () => {
    $$(".jp-pick", s.el).forEach((b) => b.setAttribute("aria-pressed", picked.includes(Number(b.dataset.jp))));
    const pv = $("#jpPreview", s.el), go = $("#jpGo", s.el);
    go.disabled = picked.length !== 2;
    if (picked.length !== 2) { pv.hidden = true; return; }
    const [a, b] = picked.map(byId);
    const fold = pre.folder ?? (a.folder || b.folder || "");
    pv.hidden = false;
    pv.innerHTML = `${pav({ members: [a, b] }, "md")}
        <label class="field grow"><span class="lbl">Name</span><input id="jpName" maxlength="24" value="${esc(pre.name || `${a.name} & ${b.name}`)}"></label>
        <label class="field grow"><span class="lbl">Folder</span><input id="jpFolder" maxlength="24" list="jpFolders" placeholder="No folder" value="${esc(fold)}"></label>
        <datalist id="jpFolders">${r.folders.map((f) => `<option value="${esc(f)}">`).join("")}</datalist>`;
  };
  $$(".jp-pick", s.el).forEach((b) => (b.onclick = () => {
    const id = Number(b.dataset.jp);
    if (picked.includes(id)) picked = picked.filter((x) => x !== id);
    else picked = [...picked, id].slice(-2);
    pre.name = undefined;
    draw();
  }));
  draw();
  $("#jpGo", s.el).onclick = async () => {
    const [a, b] = picked.map(byId);
    const name = $("#jpName", s.el).value, folder = $("#jpFolder", s.el).value;
    const keep = { picked, name, folder };
    s.close();
    // Each locked person types there own code, its checked straight away so a typo doesnt waste the other code
    const pins = {};
    for (const p of [a, b]) {
      if (!p.locked || ME.admin) continue;
      const code = await pinPad(`${p.name}'s Code`, async (c) => { await api(`/api/profiles/${p.id}/check-pin`, { pin: c }); return c; }, `${p.name} has to agree to joining`);
      if (!code) return jointSheet(r, keep);
      pins[p.id] = code;
    }
    try {
      const res = await api("/api/profiles/joint", { a: a.id, b: b.id, pins, name, folder });
      ME.profile = res.profile; ME.features = null;
      toast(`${res.profile.name} is ready`);
      location.hash = "#/home";
      if (location.hash === "#/home") hooks.route();
    } catch (e) { jointSheet(r, { ...keep, err: e.message }); }
  };
}

// Shrinks the profile icons until the whole picker fits on screen, so there's never any scrolling on it
function fitWho() {
  const who = $(".who");
  if (!who) return;
  who.style.removeProperty("--who-av");
  let size = Math.min(150, Math.max(96, innerWidth * 0.12));
  for (let i = 0; i < 20 && document.documentElement.scrollHeight > innerHeight + 1 && size > 52; i++) {
    size -= 8;
    who.style.setProperty("--who-av", size + "px");
  }
}

// A 4 digit code pad like the iphone lock screen. check gets the code and returns the result, or throws if wrong
export function pinPad(title, check, sub = "") {
  return new Promise((resolve) => {
    let code = "", busy = false, done = false;
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"];
    const s = sheet(`<div class="pin">
        <div class="pin-ic">${ic("lock")}</div><h2>${esc(title)}</h2>${sub ? `<p class="secondary">${esc(sub)}</p>` : ""}
        <div class="pin-dots" aria-live="polite">${[0, 1, 2, 3].map(() => "<i></i>").join("")}</div>
        <div class="pin-err" role="alert"></div>
        <div class="pin-keys">${keys.map((k) => k === "" ? "<span></span>" : `<button class="pin-key ${k === "del" ? "del" : ""}" data-k="${k}" aria-label="${k === "del" ? "Delete" : k}">${k === "del" ? ic("back") : k}</button>`).join("")}</div>
        <div class="actions end"><button class="btn secondary small" data-close>Cancel</button></div></div>`, { onClose: () => !done && resolve(null) });
    const dots = $$(".pin-dots i", s.el), err = $(".pin-err", s.el);
    const draw = () => dots.forEach((d, i) => d.classList.toggle("on", i < code.length));
    const press = async (k) => {
      if (busy) return;
      if (k === "del") code = code.slice(0, -1);
      else if (/\d/.test(k) && code.length < 4) code += k;
      err.textContent = "";
      draw();
      if (code.length === 4) {
        busy = true;
        try { const r = await check(code); done = true; s.close(); resolve(r); }
        catch (e) {
          err.textContent = e.message;
          $(".pin-dots", s.el).classList.add("shake");
          setTimeout(() => { const pd = $(".pin-dots", s.el); if (pd) pd.classList.remove("shake"); code = ""; draw(); busy = false; }, 500);
        }
      }
    };
    $$(".pin-key", s.el).forEach((b) => (b.onclick = () => press(b.dataset.k)));
    s.el.addEventListener("keydown", (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === "Backspace") press("del"); });
    setTimeout(() => { const f = $(".pin-key", s.el); if (f) f.focus(); }, 40);
  });
}

// The icon chooser on the profile sheets: kino's own icons, or a picture searched from movies and shows, memes or brand logos
const ICON_TABS = [["icons", "Icons"], ["movies", "Movies & TV"], ["memes", "Memes"], ["logos", "Logos"]];
const iconBox = (st) => `<div class="ib">
      <div class="ib-tabs" role="tablist">${ICON_TABS.map(([k, l]) => `<button role="tab" data-ibt="${k}" aria-selected="${k === "icons"}">${l}</button>`).join("")}</div>
      ${searchField({ form: "ibForm", input: "ibQ", cls: "ib-q", label: "Search for a picture", placeholder: "Search", hidden: true })}
      <div class="icon-grid ib-grid" role="radiogroup" aria-label="Profile icon">${iconGrid(st)}</div></div>`;
const iconGrid = (st) => AV.map((a, i) => `<button class="icon-pick" role="radio" aria-checked="${!st.image && i === st.icon}" data-i="${i}" aria-label="${a[0]}">${avatar(i, "md")}</button>`).join("");
function wireIconBox(root, st, changed) {
  let tab = "icons", seq = 0, timer = 0;
  const grid = $(".ib-grid", root), qBox = $(".ib-q", root), q = $("#ibQ", root);
  const wirePicks = () => $$(".icon-pick", grid).forEach((b) => (b.onclick = () => {
    if (b.dataset.i != null) { st.icon = Number(b.dataset.i); st.image = ""; }
    else st.image = b.dataset.img;
    $$(".icon-pick", grid).forEach((x) => x.setAttribute("aria-checked", x === b));
    changed();
  }));
  const search = async () => {
    const my = ++seq;
    grid.innerHTML = Array.from({ length: 12 }, () => `<span class="sk ib-sk"></span>`).join("");
    let items = [];
    try { items = (await api(`/api/avatars/search?src=${tab}&q=${encodeURIComponent(q.value)}`)).items; }
    catch (e) { if (my === seq) grid.innerHTML = `<p class="secondary ib-empty">${esc(e.message)}</p>`; return; }
    if (my !== seq) return;
    grid.innerHTML = items.length ? items.map((it) => `<button class="icon-pick" role="radio" aria-checked="${st.image === it.image}" data-img="${esc(it.image)}" aria-label="${esc(it.name)}" title="${esc(it.name)}">${pav({ image: it.image }, "md")}</button>`).join("")
      : `<p class="secondary ib-empty">Nothing found${q.value ? ` for "${esc(q.value)}"` : ""}.</p>`;
    wirePicks();
  };
  $$("[data-ibt]", root).forEach((b) => (b.onclick = () => {
    tab = b.dataset.ibt;
    $$("[data-ibt]", root).forEach((x) => x.setAttribute("aria-selected", x === b));
    qBox.hidden = tab === "icons";
    q.placeholder = tab === "movies" ? "Search movies and shows" : tab === "memes" ? "Search memes" : "Search brands, like Netflix";
    if (tab === "icons") { seq++; grid.innerHTML = iconGrid(st); wirePicks(); } else search();
  }));
  q.oninput = () => { clearTimeout(timer); timer = setTimeout(search, 350); };
  wireSearch(qBox, () => { clearTimeout(timer); search(); });
  wirePicks();
}

// Anyone can ask for there own profile, the admin approves it in Settings
function askProfile() {
  const st = { icon: Math.floor(Math.random() * AV.length), image: "" };
  const s = sheet(`<h2>Ask for a Profile</h2><p class="secondary">Pick a name and an icon. It shows up once the admin approves it.</p>
      <div class="edit-top"><span id="apPreview">${pav(st, "lg")}</span>
        <label class="field grow"><span class="sr">Name</span><input id="apName" maxlength="24" placeholder="Your name"></label></div>
      ${iconBox(st)}
      <div class="form-err" id="apErr" role="alert"></div>
      <div class="actions end"><button class="btn secondary small" data-close>Cancel</button><button class="btn primary small" id="apSend">Ask</button></div>`, { wide: true });
  wireIconBox(s.el, st, () => ($("#apPreview", s.el).innerHTML = pav(st, "lg")));
  $("#apSend", s.el).onclick = async () => {
    try { await api("/api/profiles/request", { name: $("#apName", s.el).value, icon: st.icon, image: st.image }); s.close(); toast("Asked the admin, your profile shows up once it's approved", 5000); }
    catch (e) { $("#apErr", s.el).textContent = e.message; }
  };
}

// Edit or add a profile: name, folder and icon. Editing your own works for everyone, adding and deleting is admin only
export function editProfile(p, done, folders) {
  const isNew = !p, joint = !!(p && p.members);
  const st = { icon: p ? p.icon : Math.floor(Math.random() * AV.length), image: p ? p.image || "" : "", members: p && p.members };
  const s = sheet(`<h2>${isNew ? "Add Profile" : joint ? "Edit Joint Profile" : "Edit Profile"}</h2>
      <div class="edit-top"><span id="epPreview">${pav(st, "lg")}</span>
        <div class="grow edit-fields">
          <label class="field"><span class="sr">Name</span><input id="epName" maxlength="24" placeholder="Name" value="${esc(p ? p.name : "")}"></label>
          <label class="field"><span class="sr">Folder</span><input id="epFolder" maxlength="24" list="epFolders" placeholder="Folder, like Barker Family" value="${esc(p ? p.folder || "" : "")}"></label>
          <datalist id="epFolders">${(folders || []).map((f) => `<option value="${esc(f)}">`).join("")}</datalist>
        </div></div>
      ${ME.admin ? `<label class="set-row kids-row"><span><b>Kids Profile</b><span class="secondary">${joint ? "Only shows family and animated titles. Stays on while either of the two is a kids profile" : "Only shows family and animated titles, and hides admin tools"}</span></span><input type="checkbox" class="switch" id="epKids" ${p && p.kids ? "checked" : ""}></label>` : ""}
      ${joint ? `<p class="secondary edit-note">The icon is made from ${esc(p.members.map((m) => m.name).join(" and "))}'s own icons, so change those to change this one.</p>`
      : `<h3 class="sheet-sub">Choose an Icon</h3>${iconBox(st)}`}
      <div class="form-err" id="epErr" role="alert"></div>
      <div class="actions between">
        ${!isNew && joint ? `<button class="btn danger small" id="epSplit">${ic("people")} Split Profile</button>` : !isNew && isAdmin() ? `<button class="btn danger small" id="epDel">${ic("trash")} Delete Profile</button>` : "<span></span>"}
        <div class="actions"><button class="btn secondary small" data-close>Cancel</button><button class="btn primary small" id="epSave">Save</button></div>
      </div>`, { wide: true });
  const redraw = () => { $("#epPreview", s.el).innerHTML = pav(st, "lg"); };
  if (!joint) wireIconBox(s.el, st, redraw);
  if (!folders) api("/api/profiles").then((r) => { const dl = $("#epFolders", s.el); if (dl) dl.innerHTML = r.folders.map((f) => `<option value="${esc(f)}">`).join(""); }).catch(() => {});
  $("#epSave", s.el).onclick = async () => {
    const body = { name: $("#epName", s.el).value, folder: $("#epFolder", s.el).value, ...(joint ? {} : { icon: st.icon, image: st.image }) };
    const kb = $("#epKids", s.el);
    try {
      if (isNew) await api("/api/admin/profiles", { ...body, kids: !!(kb && kb.checked) });
      else if (ME.admin) {
        await api(`/api/admin/profiles/${p.id}`, { ...body, ...(kb ? { kids: kb.checked } : {}) }, "PUT");
        if (ME.profile && ME.profile.id === p.id) ME.profile = (await api("/api/me")).profile;
      }
      else if (ME.profile && ME.profile.id === p.id) { const r = await api("/api/profile", body, "PUT"); ME.profile = r.profile; }
      else {
        // Not admin and not your own profile, switch to it first then save
        const sel = await api(`/api/profiles/${p.id}/select`, {});
        ME.profile = sel.profile;
        const r = await api("/api/profile", body, "PUT"); ME.profile = r.profile;
      }
      s.close(); toast(isNew ? "Profile added" : "Profile saved"); done && done();
    } catch (e) { $("#epErr", s.el).textContent = e.message; }
  };
  const del = $("#epDel", s.el);
  if (del) del.onclick = async () => {
    s.close();
    if (!(await confirmSheet(`Delete ${p.name}?`, "Their watch history, ratings and settings are deleted too, and any joint profile they're in. This can't be undone.", "Delete Profile"))) return editProfile(p, done, folders);
    try { await api(`/api/admin/profiles/${p.id}`, undefined, "DELETE"); if (ME.profile && ME.profile.id === p.id) ME.profile = null; toast("Profile deleted"); done && done(); }
    catch (e) { toast(e.message, 5000); }
  };
  const sp = $("#epSplit", s.el);
  if (sp) sp.onclick = () => { s.close(); splitJoint(p, done); };
}

// Ends a joint profile. Both people keep everything on there own profiles
export async function splitJoint(p, done) {
  const names = p.members.map((m) => m.name).join(" and ");
  if (!(await confirmSheet(`Split ${p.name}?`, `${names} keep everything they watched on their own profiles. The joint profile's My List, ratings and settings go.`, "Split Profile"))) return;
  const go = (pin) => api(`/api/profiles/${p.id}/split`, pin ? { pin } : {});
  try {
    if (p.locked && !ME.admin) { if (!(await pinPad(`Enter ${p.members.map((m) => m.name).join("'s or ")}'s Code`, go))) return; }
    else await go();
    if (ME.profile && ME.profile.id === p.id) ME.profile = null;
    toast(`${p.name} is split`);
    done ? done() : (location.hash = "#/profiles");
  } catch (e) { toast(e.message, 5000); }
}

export function start_profiles() {
  addEventListener("resize", () => { if ($(".who")) fitWho(); });
}
