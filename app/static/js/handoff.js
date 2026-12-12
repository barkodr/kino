// The Continue on this device card (another device is playing).
import { $, TV, clock, esc } from "./util.js";
import { ME, pl } from "./state.js";
import { api, deviceName } from "./api.js";
import { playFile } from "./player/play.js";

const handSeen = () => { try { return JSON.parse(sessionStorage.getItem("kinoHandOff") || "[]"); } catch (_) { return []; } };
const handKey = (x) => `${x.fid}|${Math.round(x.started)}`;
function handHide() { const el = $("#handOff"); if (el) el.remove(); }
export async function handCheck() {
  if (!ME.profile || document.hidden || !pl.el.hidden) return;
  let r;
  try { r = await api("/api/nowplaying"); } catch (_) { return; }
  const x = r && r.playing, el = $("#handOff");
  if (!x || handSeen().includes(handKey(x))) { if (el) handHide(); return; }
  if (el && el.dataset.k === handKey(x)) return;
  handHide();
  const card = document.createElement("div");
  card.id = "handOff"; card.className = "hand glass"; card.dataset.k = handKey(x); card.setAttribute("role", "alertdialog"); card.setAttribute("aria-label", "Continue on this device?");
  card.innerHTML = `<div class="hand-t"><b>Continue on this device?</b><span>${esc(x.name)}${x.sub ? ` · ${esc(x.sub)}` : ""} is playing on ${esc(deviceName(x.device))}, at ${clock(x.pos)}.</span></div>
      <div class="actions"><button class="btn primary small" id="handGo">Continue Here</button><button class="btn secondary small" id="handNo">Not Now</button></div>`;
  document.body.appendChild(card);
  const no = () => { try { sessionStorage.setItem("kinoHandOff", JSON.stringify([...handSeen(), handKey(x)].slice(-20))); } catch (_) {} handHide(); };
  $("#handNo", card).onclick = no;
  card.addEventListener("keydown", (e) => { if (e.key === "Escape" || e.key === "Backspace") { e.preventDefault(); e.stopPropagation(); no(); } });
  $("#handGo", card).onclick = async () => {
    no();
    if (x.tid) {
      location.hash = "#/title/" + x.tid;
      for (let i = 0; i < 24; i++) { await new Promise((r) => setTimeout(r, 250)); const b = $("#playMain"); if (b) { b.click(); return; } }
    }
    playFile(x.fid, { name: x.name });
  };
  if (TV) $("#handGo", card).focus({ preventScroll: true });  // a remote cannot reach a card that floats over the page, so it takes the focus
}