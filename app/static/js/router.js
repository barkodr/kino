// The router, scroll restoring, boot.
import { $, $$, LITE, TV, app, esc, safeDecode } from "./util.js";
import { ME, S, isAdmin, pl } from "./state.js";
import { closeSheet } from "./ui.js";
import { autoReport } from "./errors.js";
import { api } from "./api.js";
import { reportBtn } from "./report.js";
import { closeTrailer, stopPreviews } from "./trailers.js";
import { dlWhen, loadMe, pageDownloads } from "./offline.js";
import { applyPrefs } from "./theme.js";
import { findFocus, focusKey, refocus, wasHere } from "./focus.js";
import { stopPoll } from "./poll.js";
import { enhanceRows, recycle, tvSelects } from "./tv.js";
import { pageProfiles } from "./profiles.js";
import { liveGate, topbar, updateSyncChip, wireTopbar } from "./sidebar.js";
import { pageHome } from "./home.js";
import { pageHistory } from "./history.js";
import { closeWrapped, pageWrapped, wrappedOffer } from "./wrapped_page.js";
import { pageAlerts } from "./alerts.js";
import { pageAdmin } from "./sync.js";
import { pageSettings } from "./settings.js";
import { pageLive, stopFavRow } from "./live.js";
import { pagePerson, pageSearch } from "./search.js";
import { pageBrowse, pageMyList } from "./browse.js";
import { handCheck } from "./handoff.js";
import { pageDiscover, pageTitle } from "./title.js";


// Which sidebar item a page belongs to
const sideFor = (page) => ({ title: "", discover: "", person: "search" })[page] ?? (page || "home");
let ENTER_T = null;
  // a title id whose Fix Match opens as soon as its page is drawn (the Fix Match buttons on Library Health)

// Apple style placeholders that show the shape of the page while it loads
function skeleton(page) {
  const tiles = (n, cls = "sk-poster") => Array.from({ length: n }, () => `<div class="sk ${cls}"></div>`).join("");
  const row = (cls, n) => `<section class="shelf"><div class="sk sk-line" style="width:180px"></div><div class="row posters">${tiles(n, cls)}</div></section>`;
  if (page === "home" || !page) return `<div class="sk sk-hero"></div><main class="page under-hero">${row("sk-wide", 4)}${row("sk-poster", 7)}</main>`;
  if (page === "title" || page === "discover") return `<div class="sk sk-hero short"></div><main class="page under-hero">${row("sk-wide", 4)}</main>`;
  if (page === "settings" || page === "history" || page === "alerts" || page === "sync" || page === "health" || page === "activity" || page === "server" || page === "admin") return `<main class="page admin-page"><div class="sk sk-title"></div><div class="sk sk-card"></div><div class="sk sk-card"></div></main>`;
  if (page === "search") return `<main class="page"><div class="sk sk-search"></div><div class="sk sk-line" style="width:200px;margin-top:32px"></div><div class="grid">${tiles(12)}</div></main>`;
  return `<main class="page"><div class="sk sk-title"></div><div class="grid">${tiles(14)}</div></main>`;
}
const SCROLLS = (() => { try { return JSON.parse(sessionStorage.getItem("kino-scroll") || "{}"); } catch (_) { return {}; } })();
function saveScroll(hash) {
  if (!hash || !app.firstElementChild || $(".sk", app)) return;  // not while it is still only the placeholder shapes
  const k = focusKey(document.activeElement) || (TV && S.LAST_FOCUS && S.LAST_FOCUS.isConnected ? focusKey(S.LAST_FOCUS) : null);
  SCROLLS[hash] = { y: Math.round(scrollY), rows: $$(".row", app).map((r) => Math.round(r.scrollLeft)), at: Date.now(),
                    key: k ? { tag: k.tag, text: k.text.slice(0, 80), sel: k.sel || null, sec: k.sec || null, idx: k.idx ?? -1, tid: k.tid || null } : null };
  const keep = Object.entries(SCROLLS).sort((a, b) => b[1].at - a[1].at).slice(0, 12);
  Object.keys(SCROLLS).forEach((h) => delete SCROLLS[h]);
  keep.forEach(([h, v]) => (SCROLLS[h] = v));
  try { sessionStorage.setItem("kino-scroll", JSON.stringify(SCROLLS)); } catch (_) {}
}
function restoreScroll(e, n) {
  let stop = false, tries = 0, still = 0, lastH = 0, placed = false;
  const cancel = () => { stop = true; };
  ["wheel", "touchstart", "keydown", "pointerdown"].forEach((ev) => addEventListener(ev, cancel, { once: true, passive: true }));
  const rows = () => $$(".row", app).forEach((r, i) => { if (e.rows && e.rows[i]) r.scrollLeft = e.rows[i]; });
  const want = e.key ? { el: document.createElement("i"), ...e.key } : null;
  const focusBack = () => {
    if (!want) return;
    // The page puts its own focus somewhere first (the tv lands on the search box or the first card), the card you were on wins
    const a = document.activeElement;
    if (a && a !== document.body && app.contains(a) && TV) a.blur();
    refocus(want);
  };
  const done = () => {
    window.scrollTo(0, e.y);
    rows();
    focusBack();
    setTimeout(() => { if (!stop && n === S.ROUTE_N) { rows(); window.scrollTo(0, e.y); } }, 700);
  };
  const step = () => {
    if (stop || n !== S.ROUTE_N) return;
    const h = document.documentElement.scrollHeight;
    still = h > lastH ? 0 : still + 1;
    lastH = h;
    // A long list loads a page at a time as you near the bottom, so go on loading until the page is as tall as it was (and the card that had
    // the focus is there). It gives up when the page stops growing for a few seconds
    const tall = h >= e.y + innerHeight, there = !want || findFocus(want);
    // Tall enough already, the scroll goes back straight away even if the card is still on its way (search results come in a bit later)
    if (tall && !placed) { placed = true; window.scrollTo(0, e.y); rows(); }
    if ((tall && there) || still >= 12 || tries >= 120) { done(); return; }
    if (!tall) window.scrollTo(0, h);
    tries++;
    setTimeout(step, 250);
  };
  step();
}

export async function softRoute() {
  // Back from the player the focus is nowhere (the player's buttons were hidden), so on a TV the card that started it gets it back
  const y = scrollY, k = focusKey(document.activeElement) || (TV && S.LAST_FOCUS && S.LAST_FOCUS.isConnected ? focusKey(S.LAST_FOCUS) : null), h = app.offsetHeight;
  S.SOFT = true;
  app.style.minHeight = h + "px";
  try { await route(); } finally { S.SOFT = false; }
  window.scrollTo(0, y);
  requestAnimationFrame(() => { app.style.minHeight = ""; const a = document.activeElement; if (TV && a && pl.el.contains(a)) a.blur(); refocus(k); if (LITE) recycle(); });
}

export async function route(ev) {
  stopPoll();
  clearInterval(S.HERO_T);
  clearTimeout(S.SCAN_T);
  stopFavRow();
  closeSheet();
  stopPreviews(); closeTrailer(); closeWrapped();
  if (S.DL_UNSUB) { S.DL_UNSUB(); S.DL_UNSUB = null; }
  const [, page, arg] = (location.hash || "#/").split("?")[0].split("/");
  const n = ++S.ROUTE_N;
  const changed = (location.hash.split("?")[0]) !== S.LAST_PAGE;
  const back = wasHere();
  if (changed && !S.SOFT && S.LAST_PAGE) saveScroll(S.LAST_PAGE);
  // Remembers where a title page was opened from. The app reloads the page after the player on low memory tvs,
  // which wipes the back history, and back then went to Home instead of where you were
  // The whole address is kept (a search with its words, Movies with its filters), not just the page, or Back after a reload came to an empty search
  if (changed && S.LAST_PAGE && ["title", "discover", "person"].includes(page)) {
    let from = S.LAST_PAGE;
    try { const o = ev && ev.oldURL ? new URL(ev.oldURL).hash : ""; if (o && o.split("?")[0] === S.LAST_PAGE) from = o; } catch (_) {}
    try { sessionStorage.setItem("kino-from", from); } catch (_) {}
  }
  try {
    if (!ME.profile || page === "profiles" || !page) {
      if (!ME.profile && page !== "profiles") {
        const me = await loadMe();
        ME.profile = me.profile; ME.admin = me.admin; ME.ip = me.ip;
      }
      if (!ME.profile || page === "profiles") { document.body.classList.remove("with-side"); S.LAST_PAGE = null; return pageProfiles(false); }
      if (!page) { location.hash = "#/home"; return; }
    }
    // No connection: only the downloads page works, so anything else goes there
    if (S.OFFLINE && page !== "downloads" && page !== "profiles") { location.replace("#/downloads"); return; }
    dlWhen();
    applyPrefs();
    // Which sections the sidebar has (Live TV, Videos), asked once and again after the admin changes addons or playlists
    if (!ME.features) ME.features = await api("/api/features").catch(() => ({}));
    if (page === "live" && !isAdmin()) {
      if (!(await liveGate())) { if (n === S.ROUTE_N) location.hash = S.LAST_PAGE && !S.LAST_PAGE.startsWith("#/live") ? S.LAST_PAGE : "#/home"; return; }
      if (n !== S.ROUTE_N) return;
    }
    // The sidebar stays and the page swaps to a skeleton straight away, so nothing jumps while it loads
    topbar(sideFor(page));
    document.body.classList.add("with-side");
    if (changed) { app.innerHTML = skeleton(page); app.classList.remove("enter"); window.scrollTo(0, 0); }
    if (page === "movies") await pageBrowse("movie");
    else if (page === "shows") await pageBrowse("series");
    else if (page === "live") await pageLive(arg || "");
    else if (page === "title" && arg) await pageTitle(arg);
    else if (page === "discover" && arg) await pageDiscover(safeDecode(arg), safeDecode(location.hash.split("?")[0].split("/")[3] || ""));
    else if (page === "search") await pageSearch();
    else if (page === "person" && arg) await pagePerson(safeDecode(arg));
    else if (page === "wrapped") await pageWrapped(arg || "");
    else if (page === "downloads") await pageDownloads();
    else if (page === "mylist") await pageMyList();
    else if (page === "alerts") await pageAlerts();
    else if (page === "settings") await pageSettings();
    else if (page === "admin" && isAdmin()) await pageAdmin(arg);
    else if (page === "health" && isAdmin()) await pageAdmin("health");
    else if (page === "activity" && isAdmin()) await pageAdmin("activity");
    else if (page === "history") await pageHistory();
    else if (page === "sync" && isAdmin()) await pageAdmin("sync");
    else if (page === "server" && isAdmin()) await pageAdmin("server");
    else if (page && page !== "home") {
      // An address that is not a page (a typo, an old link), or an admin page for someone who isnt admin. It used to just show Home, which looked like the link worked
      app.innerHTML = topbar("") + `<main class="page"><div class="empty"><h2>That page isn't here</h2><p>The link may be old or mistyped${page === "sync" || page === "server" ? ", or it is only for the admin" : ""}.</p>
          <a class="btn secondary small" href="#/home">Go Home</a></div></main>`;
      wireTopbar();
    } else await pageHome();
    if (isAdmin() && page !== "sync" && page !== "home") api("/api/admin/sync").then((s) => { S.SYNC = s; updateSyncChip(); }).catch(() => {});
    if (n === S.ROUTE_N) { enhanceRows(app); tvSelects(app); }
    const saved = changed && back && n === S.ROUTE_N ? SCROLLS[location.hash.split("?")[0]] : null;
    if (changed && n === S.ROUTE_N) {
      // Tells screen readers which page opened, the page itself no longer announces everything that changes in it
      const say = $("#routeSay"), h1 = $(".large-title, .hero-name", app);
      if (say) say.textContent = page === "home" || !page ? "Home" : h1 ? h1.textContent : "";
      void app.offsetWidth; app.classList.add("enter");
      // Only the first draw of a page animates, pages that refresh themselves every few seconds stay still
      clearTimeout(ENTER_T); ENTER_T = setTimeout(() => app.classList.remove("enter"), 900);
      // On a tv the remote lands on the page's main button after picking something in the sidebar
      if (TV) {
        // Goes through these in order, so a title page always starts on Play even if something else comes first on the page
        const el = [".hero-slide.on [data-heroplay]", "#playMain", "#pdPlay", "#vPlay", "#pdBox #listBtn", "#sq", ".tile", "main button", "main a[href]"]
          .map((q) => $(q, app)).find(Boolean);
        if (el) el.focus({ preventScroll: true });
        S.AUTO_FOCUS = el || null;
        const side = $("#side"); if (side) side.classList.remove("open");
      }
    }
    // Also when the page wasnt scrolled down at all: a row scrolled sideways or the card the remote was on still go back
    if (saved && (saved.y > 0 || saved.key || (saved.rows || []).some((x) => x > 0)) && page !== "wrapped") restoreScroll(saved, n);
    if ((page === "home" || !page) && ME.profile) setTimeout(() => { if (n === S.ROUTE_N) wrappedOffer(); }, 4500);
    if (n === S.ROUTE_N) {
      S.LAST_PAGE = location.hash.split("?")[0];  // a draw that was replaced by a newer one doesn't count as the page that was shown
      try { history.replaceState({ kino: 1 }, "", location.href); } catch (_) {}
    }
  } catch (e) {
    if (e.message === "pick profile" || n !== S.ROUTE_N) return;
    if (e.status === 403 && /allow list/.test(e.message)) {
      location.href = "/gate";
      return;
    }
    S.LAST_PAGE = location.hash.split("?")[0];  // the error page is what is on screen now, going back from it is a change of page too
    autoReport("page", `${location.hash.split("?")[0] || "#/"} ${e.message}`);
    app.innerHTML = (ME.profile ? topbar("") : "") + `<main class="page"><div class="empty"><h2>Something went wrong</h2><p>${esc(e.message)}</p>
        <a class="btn secondary small" href="#/home">Go Home</a> ${reportBtn("page", `${location.hash.split("?")[0] || "#/"} ${e.message}`)}</div></main>`;
    if (ME.profile) wireTopbar();
  }
}
// The place saved as the page went away last time (a reload in the middle of an episode) goes in before anything asks where things are up to,
// otherwise the page could load first and show the place from 10 seconds earlier, or from before the episode was finished
const PEND = (() => { try { const x = JSON.parse(sessionStorage.getItem("kino-pos") || "null"); sessionStorage.removeItem("kino-pos"); return x && x.file_id && Date.now() - x.at < 10 * 60000 ? x : null; } catch (_) { return null; } })();

export function start_router() {

  // Coming back from the player the page refreshes in place: same scroll, same focus, the old page held at its height
  // while the new one draws, so resume bars update without the page jumping or flashing
  // Going back to a page (the back button, the remote's Back, swiping back) puts it where it was left: the scroll, how far a long list had loaded,
  // the rows that were scrolled sideways and, on a tv, the card the remote was on. Opening a page any other way starts at the top like before
  try { history.scrollRestoration = "manual"; } catch (_) {}
  // On a TV the app's own player covers the page, and the app can load the page again behind it (seen on the emulator: Back from the player
  // came to a fresh Home with the remote on the hero's Play button). So where the remote was is saved as the page goes out of sight, and the
  // page drawn again puts it back on that card
  document.addEventListener("visibilitychange", () => { if (TV && document.hidden && ME.profile && pl.el.hidden) saveScroll((location.hash || "#/home").split("?")[0]); });
  window.addEventListener("hashchange", route);
  if (PEND) Promise.race([api("/api/progress", { file_id: PEND.file_id, pos: PEND.pos, dur: PEND.dur }).catch(() => {}), new Promise((ok) => setTimeout(ok, 3000))]).then(() => route());
  else route();
  setInterval(handCheck, 20000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) handCheck(); });
  setTimeout(handCheck, 4000);

  // Installable app, the service worker only caches the app shell, never videos or api calls
  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
    window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
  }
}
