// Kino's page. Everything is in the modules in js/, this one only starts it.
// The start functions run in the order the code ran when it was one file (listeners are added in that order).
import { hooks } from "./js/state.js";
import { start_util } from "./js/util.js";
import { start_ui } from "./js/ui.js";
import { start_errors } from "./js/errors.js";
import { start_report } from "./js/report.js";
import { start_trailers } from "./js/trailers.js";
import { start_offline } from "./js/offline.js";
import { start_player_core } from "./js/player/core.js";
import { start_theme } from "./js/theme.js";
import { start_settings_admin } from "./js/settings_admin.js";
import { start_focus } from "./js/focus.js";
import { start_app_update } from "./js/app_update.js";
import { start_tv } from "./js/tv.js";
import { start_tiles } from "./js/tiles.js";
import { start_profiles } from "./js/profiles.js";
import { start_player_loader } from "./js/player/loader.js";
import { start_sidebar } from "./js/sidebar.js";
import { start_live_player } from "./js/live_player.js";
import { start_player_native } from "./js/player/native.js";
import { closePlayer, start_player_session } from "./js/player/session.js";
import { playNext, start_player_controls } from "./js/player/controls.js";
import { nextSource } from "./js/player/sources.js";
import { buildMenus } from "./js/player/menus.js";
import { playFile, startHls } from "./js/player/play.js";
import { start_home_own_1, start_home_own_2 } from "./js/home_own.js";
import { start_home } from "./js/home.js";
import { start_player_watch } from "./js/player/watch.js";
import { start_player_events } from "./js/player/events.js";
import { start_alerts } from "./js/alerts.js";
import { start_live } from "./js/live.js";
import { start_remote } from "./js/remote.js";
import { route, softRoute, start_router } from "./js/router.js";

// Functions that lower modules call on higher ones.
Object.assign(hooks, { buildMenus, closePlayer, nextSource, playFile, playNext, route, softRoute, startHls });

start_util();  // if (STANDALONE) { const vp = document.querySelector('meta[name="vi
start_report();  // document.addEventListener("click", (e) => { const b = e.target.clo
start_errors();  // window.addEventListener("unhandledrejection", (e) => { const r = e
start_tiles();  // document.addEventListener("error", (e) => { const el = e.target; 
start_ui();  // document.addEventListener("pointerdown", (e) => { if (e.pointerType !=
start_home_own_1();  // if (TV) { let hold = null, sheetAt = 0, heldOpen = false; cons
start_theme();  // applyTheme(); matchMedia("(prefers-color-scheme: dark)").addEventLis
start_sidebar();  // chrome.id = "chrome"; document.body.prepend(chrome); let SIDE_KEY 
start_profiles();  // addEventListener("resize", () => { if ($(".who")) fitWho(); }); // 
start_trailers();  // document.addEventListener("mousemove", (e) => { HV.x = e.clientX; HV.y
start_home_own_2();  // document.addEventListener("visibilitychange", () => { if (!document.hi
start_home();  // document.addEventListener("click", (e) => { if (!e.target.closest(
start_live();  // document.addEventListener("click", (e) => { const em = e.target.cl
start_live_player();  // document.addEventListener("keydown", (e) => { if (!EMB) return; 
start_settings_admin();  // document.addEventListener("toggle", (e) => { const d = e.target; 
start_alerts();  // setInterval(alertsRefresh, 90000); setTimeout(alertsRefresh, 5000); 
start_player_core();  // $("#pClose").innerHTML = ic("close"); if (ANDROID && TV) $("#pClose"
start_player_loader();  // window.addEventListener("keydown", (e) => { if (!LOAD.on || !$("#p
start_player_native();  // window.kinoNativeDone = (r) => { const cur = NATIVE; NATIVE = null
start_player_session();  // setInterval(() => plogFlush(false), 30000); function aheadNow() { 
start_player_watch();  // $("#stillYes").onclick = () => { $("#pStill").hidden = true; pl.v.play
start_player_events();  // v.poster = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAA
start_player_controls();  // v.addEventListener("error", () => { if (pl.mode === "direct" && pl
start_focus();  // document.addEventListener("focusin", (e) => { const t = e.target, 
start_remote();  // if (TV) { document.body.classList.add("tv"); // Focus scrollin
start_app_update();  // if (ANDROID) { setTimeout(checkAppUpdate, 4000); document.addE
start_tv();  // if (LITE) { document.addEventListener("scroll", recycleSoon, { cap
start_offline();  // addEventListener("offline", () => { if (offlineAvail() && cachedMe()) 
start_router();  // try { history.scrollRestoration = "manual"; } catch (_) {} // Every 
