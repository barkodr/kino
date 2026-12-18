// App update offer in the Android app.
import { $, ANDROID, esc } from "./util.js";
import { ic } from "./icons.js";
import { S, pl } from "./state.js";
import { sheet, toast } from "./ui.js";

// ---------------------------------------------------------- app updates
// When the app opens it checks if the server has a newer version, and offers to install it. Never while watching
// It runs when the app opens, when it comes back to the front (a TV keeps the app alive in the background, so opening it again is not a new start),
// when the window gets focus again, and every 20 minutes while it is open. Never twice within 15 seconds, and never a second offer on top of one
let UPD_WAIT = false, UPD_AT = 0;
// must: the app is too old to play videos with this server (its player cannot start them any more), so the offer is made now, whatever Later said before
export async function checkAppUpdate(must) {
  if (!ANDROID || UPD_WAIT || $("#updLater") || (!must && Date.now() - UPD_AT < 15000)) return;
  UPD_AT = Date.now();
  let r;
  try { r = await (await fetch("/app/version?t=" + Date.now(), { credentials: "same-origin", cache: "no-store" })).json(); } catch (_) { return; }
  const mine = window.KinoAndroid.versionCode ? window.KinoAndroid.versionCode() : 0;
  if (!r.code || r.code <= mine) { if (must) toast(`This version of the app is too old to play videos. Open ${location.host}/app to get the new one`, 9000); return; }
  try { if (!must && localStorage.getItem("kino-update-later") === String(r.code) && Date.now() - Number(localStorage.getItem("kino-update-at") || 0) < 86400000) return; } catch (_) {}
  const wait = () => (!pl.el.hidden || S.sheetClose ? setTimeout(wait, 5000) : (UPD_WAIT = false, offer()));
  const offer = () => {
    const can = typeof window.KinoAndroid.installUpdate === "function";
    const s = sheet(`<div class="sheet-icon">${ic("download")}</div><h2>${must ? "Update Kino to Keep Watching" : `Kino ${esc(r.name)} is Ready`}</h2>
        ${must ? `<p class="secondary">This version of the app is too old to play videos any more. Updating takes a few seconds.</p>` : ""}
        <p class="secondary">${can ? "There's a newer version of the app. It downloads in a few seconds, then Android asks you to install it. The first time it may ask you to allow Kino to install apps: turn that on, then press Back." : `There's a newer version of the app. Open <b class="mono">${esc(location.host)}/app</b> in the Downloader app to install it, after that updates install from here.`}</p>
        <div class="upd-bar" hidden><i></i></div><div class="form-err" id="updErr" role="alert"></div>
        <div class="actions end"><button class="btn secondary small" data-close id="updLater">Later</button>${can ? `<button class="btn primary small" id="updGo">Update Now</button>` : ""}</div>`);
    $("#updLater", s.el).addEventListener("click", () => { try { localStorage.setItem("kino-update-later", String(r.code)); localStorage.setItem("kino-update-at", String(Date.now())); } catch (_) {} });
    const go = $("#updGo", s.el);
    if (!go) return;
    window.kinoUpdate = (u) => {
      const bar = $(".upd-bar", s.el), err = $("#updErr", s.el);
      if (!bar) return;
      if (u.state === "downloading") { bar.hidden = false; $("i", bar).style.width = (u.progress < 0 ? 50 : u.progress) + "%"; go.textContent = u.progress < 0 ? "Downloading…" : `Downloading ${u.progress}%`; }
      else if (u.state === "permission") { err.textContent = "Turn on \"Allow from this source\" for Kino, then come back here."; go.disabled = false; go.textContent = "Update Now"; }
      else if (u.state === "denied") { err.textContent = "Kino isn't allowed to install updates yet. Turn it on in the settings that opened, then try again."; go.disabled = false; go.textContent = "Try Again"; }
      else if (u.state === "installing") { go.textContent = "Installing…"; }
      else if (u.state === "error") { err.textContent = u.message || "The update didn't download, try again."; go.disabled = false; go.textContent = "Try Again"; }
    };
    go.onclick = () => { go.disabled = true; go.textContent = "Starting…"; $("#updErr", s.el).textContent = ""; window.KinoAndroid.installUpdate(r.url || "/app"); };
  };
  UPD_WAIT = true;
  wait();
}

export function start_app_update() {
  if (ANDROID) {
    setTimeout(checkAppUpdate, 4000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) setTimeout(checkAppUpdate, 1500); });
    window.addEventListener("focus", () => setTimeout(checkAppUpdate, 1500));
    window.addEventListener("pageshow", () => setTimeout(checkAppUpdate, 1500));
    setInterval(checkAppUpdate, 20 * 60 * 1000);
  }

  window.kinoPip = (on) => document.body.classList.toggle("pip", !!on);
}
