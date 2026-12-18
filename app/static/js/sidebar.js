// The side menu and the top bar, the sync chip.
import { $, $$, TV, esc } from "./util.js";
import { ic, pav } from "./icons.js";
import { ME, S, hooks, isAdmin, kidsMode } from "./state.js";
import { confirmSheet, sheet, toast } from "./ui.js";
import { api } from "./api.js";
import { offlineAvail } from "./offline.js";
import { themePicker, wireThemePicker } from "./theme.js";
import { adminLogin } from "./profiles.js";


// ---------------------------------------------------------- sidebar, like the apple tv app
// It lives outside the page so it stays put between pages, a pill slides to the active item, and it shrinks to an
// icon rail when you're not using it and grows back out over the content when you point at it or tab into it
const GROUP_KEY = "kino-settings-open";
export const chrome = document.createElement("div");
let SIDE_ACTIVE = "";

export function topbar(active) {
  const p = ME.profile;
  if (!p) return "";
  const key = [p.id, p.name, p.icon, p.kids, isAdmin(), JSON.stringify(ME.features || {})].join("|");
  if (key !== S.SIDE_KEY) { S.SIDE_KEY = key; renderSide(); }
  setActive(active);
  return "";
}

function renderSide() {
  const p = ME.profile;
  let open = false;
  try { open = localStorage.getItem(GROUP_KEY) === "1"; } catch (_) {}
  const item = (k, label, icon, extra = "") => `<a class="side-item" href="#/${k}" data-k="${k}"><span class="side-ic">${ic(icon)}</span><span class="side-lbl">${label}</span>${extra}</a>`;
  const F = ME.features || {};
  const main = [["search", "Search", "search"], ["home", "Home", "home"], ["movies", "Movies", "film"], ["shows", "TV Shows", "tv"],
    ...(F.live ? [["live", "Live TV", "live"]] : []), ["mylist", "My List", "bookmark"]];
  const group = [["settings", "Settings", "gear"], ["history", "History", "clock"]];
  if (isAdmin()) group.push(["admin", "Admin", "server"]);
  chrome.innerHTML = `<aside class="side" id="side" aria-label="Kino">
      <span class="side-shine" aria-hidden="true"></span>
      <div class="menu-wrap side-top">
        <button class="side-me" id="avatarBtn" aria-haspopup="true" aria-label="Profile menu"><span class="side-av">${pav(p, "xs")}<i class="alert-dot side-av-dot" data-alertdot hidden></i></span><span class="side-lbl side-name">${esc(p.name)}</span><span class="side-lbl side-time" id="sideTime">${clockNow()}</span></button>
        <div class="menu drop side-menu" id="avatarMenu" hidden>
          <a href="#/alerts" class="mi">${ic("bell")} Alerts <span class="mi-badge"><i class="alert-dot" data-alertdot hidden></i></span></a>
          ${offlineAvail() ? `<a href="#/downloads" class="mi">${ic("download")} Downloads</a>` : ""}
          <a href="#/wrapped" class="mi">${ic("sparkle")} Kino Wrapped</a>
          <a href="#/profiles" class="mi">${ic("people")} Switch Profile</a>
          ${kidsMode() ? "" : isAdmin() ? `<button class="mi" id="adminOut">${ic("lock")} Sign Out of Admin</button>` : `<button class="mi" id="adminIn">${ic("lock")} Admin Sign In</button>`}
          <div class="menu-sep"></div>
          <div class="menu-label">Appearance</div>
          ${themePicker("menuTheme")}
        </div>
      </div>
      <div class="side-items">
        <span class="side-pill" id="sidePill" aria-hidden="true"></span>
        <nav class="side-nav" aria-label="Sections">${main.map(([k, l, i]) => item(k, l, i, k === "live" && !isAdmin() ? `<span class="side-badge soon"><span class="txt">Soon</span></span>` : "")).join("")}</nav>
        <div class="side-group ${open ? "open" : ""}" id="sideGroup">
          <button class="side-head" id="sideHead" aria-expanded="${open}" aria-label="Settings"><span class="side-lbl">Settings</span>${ic("chevron")}</button>
          <div class="side-sub"><div class="side-sub-in">${group.map(([k, l, i]) => item(k, l, i, k === "admin" ? `<span class="side-badge" id="syncChip"><span class="dot"></span><span class="txt"></span></span>` : "")).join("")}</div></div>
        </div>
      </div>
    </aside>
    <nav class="tabbar" aria-label="Sections">
      ${[["home", "Home", "home"], ["movies", "Movies", "film"], ["shows", "TV Shows", "tv"], ...(F.live ? [["live", "Live", "live"]] : []), ["search", "Search", "search"]].map(([k, l, i]) =>
      `<a class="tb-item" href="#/${k}" data-k="${k}">${ic(i)}<span>${l}</span>${k === "live" && !isAdmin() ? `<i class="tb-soon" aria-label="coming soon"></i>` : ""}</a>`).join("")}
      <button class="tb-item" id="tbMore" data-k="more">${pav(p, "xs")}<span>${esc(p.name)}</span><i class="alert-dot tb-alert" data-alertdot hidden></i></button>
    </nav>`;
  wireSide();
}

// Live TV isn't finished yet, so anyone who isn't an admin is told that before it opens and has to say they want to look anyway (once per visit)
const LIVE_OK_KEY = "kino-live-ok";
export async function liveGate() {
  if (isAdmin()) return true;
  try { if (sessionStorage.getItem(LIVE_OK_KEY) === "1") return true; } catch (_) {}
  const ok = await confirmSheet("Live TV is coming soon", "It isn't fully working yet, so channels might not play or might stop. Would you like to take a look anyway? You'd be going in at your own risk.", "Take a Look", false);
  if (ok) { try { sessionStorage.setItem(LIVE_OK_KEY, "1"); } catch (_) {} }
  return ok;
}

// Moves the highlight pill to the current page with a spring, like the selection on apple tv
export function setActive(active) {
  SIDE_ACTIVE = active;
  const inGroup = ["settings", "history", "admin"].includes(active);
  if (inGroup) { const g = $("#sideGroup"); if (g && !g.classList.contains("open")) toggleGroup(true, false); }
  $$("#chrome [data-k]").forEach((a) => {
    const on = a.dataset.k === active || (a.dataset.k === "more" && ["mylist", "alerts", "settings", "history", "admin"].includes(active));
    on ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  });
  placePill();
}
function placePill(instant) {
  const pill = $("#sidePill"), cur = $(`.side-item[aria-current="page"]`);
  if (!pill) return;
  // The page is in the Settings group but the group is folded away: no pill (it showed as a blank white shape),
  // the Settings heading gets highlighted instead
  const folded = !!(cur && cur.closest(".side-group:not(.open)"));
  const head = $("#sideHead"); if (head) head.classList.toggle("holds-current", folded);
  if (!cur || !cur.offsetParent || folded) { pill.style.opacity = "0"; return; }
  // Layout offsets instead of screen positions, so it still lines up when TVs zoom the whole page
  let top = 0;
  for (let el = cur; el && el !== pill.parentElement; el = el.offsetParent) top += el.offsetTop;
  if (instant) pill.style.transition = "none";
  pill.style.opacity = "1";
  pill.style.transform = `translateY(${top}px)`;
  pill.style.height = `${cur.offsetHeight}px`;
  if (instant) { void pill.offsetWidth; pill.style.transition = ""; }
}
function toggleGroup(open, save = true) {
  const g = $("#sideGroup");
  if (!g) return;
  g.classList.toggle("open", open);
  $("#sideHead").setAttribute("aria-expanded", open);
  if (save) { try { localStorage.setItem(GROUP_KEY, open ? "1" : "0"); } catch (_) {} }
  // The pill follows the item while the group slides open or shut
  const t0 = performance.now();
  const follow = () => { placePill(true); if (performance.now() - t0 < 450) requestAnimationFrame(follow); };
  requestAnimationFrame(follow);
}

// 24 hour clock in whatever time zone this device is set to
const clockNow = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function setOpen(open) {
  const side = $("#side");
  if (!side || side.classList.contains("open") === open) return;
  side.classList.toggle("open", open);
  // Opening the rail changes item sizes, so the pill follows it while it grows or shrinks
  const t0 = performance.now();
  const follow = () => { placePill(true); if (performance.now() - t0 < 520) requestAnimationFrame(follow); };
  requestAnimationFrame(follow);
}

function wireSide() {
  const side = $("#side"), b = $("#avatarBtn"), m = $("#avatarMenu");
  b.onclick = (e) => {
    e.stopPropagation(); m.hidden = !m.hidden; side.classList.toggle("pinned", !m.hidden);
    // With a remote the focus goes into the menu, back closes it again
    if (TV && !m.hidden) { const f = $(".mi", m); if (f) setTimeout(() => f.focus(), 30); }
  };
  m.addEventListener("click", (e) => e.stopPropagation());
  // Tapping anywhere else closes the profile menu again, there's no mouse leaving on a touch screen
  if (!window.__sideOut) { window.__sideOut = true; document.addEventListener("click", (e) => { const sd = $("#side"), mm = $("#avatarMenu"); if (sd && mm && !mm.hidden && !sd.contains(e.target)) { mm.hidden = true; sd.classList.remove("pinned"); } }); }
  $$(".mi", m).forEach((x) => x.addEventListener("click", () => { m.hidden = true; side.classList.remove("pinned"); }));
  // Escape closes the profile menu from a keyboard, like the other menus do (on a tv the back button already did)
  if (!TV && !window.__sideEsc) {
    window.__sideEsc = true;
    document.addEventListener("keydown", (e) => {
      const mm = $("#avatarMenu");
      if (e.key !== "Escape" || !mm || mm.hidden) return;
      mm.hidden = true; $("#side").classList.remove("pinned");
      const ab = $("#avatarBtn"); if (ab) ab.focus();
    });
  }
  wireThemePicker(m);
  const ai = $("#adminIn"); if (ai) ai.onclick = () => adminLogin(() => hooks.route());
  const ao = $("#adminOut"); if (ao) ao.onclick = async () => { await api("/api/admin/logout", {}); ME.admin = null; toast("Signed out of admin"); hooks.route(); };
  $("#sideHead").onclick = () => toggleGroup(!$("#sideGroup").classList.contains("open"));
  // Opens when you point at it or tab into it with the keyboard, and folds away again as soon as you pick
  // something, like the apple tv sidebar. Clicking leaves focus on the link, so focus alone never keeps it open
  // Only a real mouse opens it by pointing. On a touch screen (ipad, iphone on its side) a tap also fires mouseenter and the
  // sidebar would open and stay open till you tapped somewhere else, there it stays a slim rail and the profile button opens the menu
  side.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !side.classList.contains("rest")) setOpen(true); });
  side.addEventListener("pointerleave", (e) => { if (e.pointerType !== "mouse") return; side.classList.remove("rest"); setOpen(false); });
  side.addEventListener("focusin", (e) => { if (e.target.matches(":focus-visible")) setOpen(true); });
  side.addEventListener("focusout", (e) => { if (!side.contains(e.relatedTarget)) setOpen(false); });
  $$(".side-item", side).forEach((a) => a.addEventListener("click", () => {
    side.classList.add("rest");
    setOpen(false);
    a.blur();
  }));
  // Phones get a tab bar, the last tab opens everything else
  $("#tbMore").onclick = () => {
    const p = ME.profile;
    const row = (href, icon, label) => `<a class="more-row" href="${href}" data-close>${ic(icon)}<span>${label}</span>${ic("chevron")}</a>`;
    const sh = sheet(`<div class="more-head">${pav(p, "md")}<div><h2>${esc(p.name)}</h2><span class="secondary">${p.kids ? "Kids Profile" : "Profile"}</span></div></div>
        <div class="more-list">${row("#/mylist", "bookmark", "My List")}${row("#/alerts", "bell", "Alerts")}${offlineAvail() ? row("#/downloads", "download", "Downloads") : ""}${row("#/wrapped", "sparkle", "Kino Wrapped")}${row("#/settings", "gear", "Settings")}${row("#/history", "clock", "History")}
          ${isAdmin() ? row("#/admin", "server", "Admin") : ""}
          ${row("#/profiles", "people", "Switch Profile")}</div>
        <div class="menu-label">Appearance</div>${themePicker("sheetTheme")}
        ${kidsMode() ? "" : `<div class="actions end" style="margin-top:18px">${isAdmin() ? `<button class="btn secondary small" id="mAdminOut">Sign Out of Admin</button>` : `<button class="btn secondary small" id="mAdminIn">${ic("lock")} Admin Sign In</button>`}</div>`}`);
    wireThemePicker(sh.el);
    const mi = $("#mAdminIn", sh.el); if (mi) mi.onclick = () => { sh.close(); adminLogin(() => hooks.route()); };
    const mo = $("#mAdminOut", sh.el); if (mo) mo.onclick = async () => { sh.close(); await api("/api/admin/logout", {}); ME.admin = null; toast("Signed out of admin"); hooks.route(); };
  };
}

export function wireTopbar() {
  document.body.classList.add("with-side");
  window.onscroll = null;
  requestAnimationFrame(() => placePill(!$("#sidePill") || $("#sidePill").style.opacity !== "1"));
  updateSyncChip();
}

export function syncState(s) {
  if (!s) return { cls: "", text: "Sync" };
  if (s.paused) return { cls: "paused", text: "Paused" };
  const st = s.service.state;
  if (st === "active" || st === "activating") {
    const c = s.current;
    if (c && c.total) return { cls: "running", text: `${Math.floor((c.bytes / c.total) * 100)}%` };
    return { cls: "running", text: "Syncing" };
  }
  if (s.status && s.status.last_run && s.status.last_run.result === "error") return { cls: "error", text: "Error" };
  return { cls: "", text: "Idle" };
}
export function updateSyncChip() {
  const c = $("#syncChip");
  if (!c || !S.SYNC) return;
  const s = syncState(S.SYNC);
  c.className = `side-badge ${s.cls}`;
  c.querySelector(".txt").textContent = s.cls === "running" || s.cls === "paused" || s.cls === "error" ? s.text : "";
}

export function start_sidebar() {
  chrome.id = "chrome";
  document.body.prepend(chrome);
  // Ticks over right on the minute instead of up to 20 seconds late
  (function tickClock() { const t = $("#sideTime"); if (t) t.textContent = clockNow(); setTimeout(tickClock, 60000 - (Date.now() % 60000) + 50); })();
  addEventListener("resize", () => placePill(true));
  document.addEventListener("click", () => { const m = $("#avatarMenu"); if (m && !m.hidden) { m.hidden = true; $("#side").classList.remove("pinned"); } });
}
