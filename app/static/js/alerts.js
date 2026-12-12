// Alerts (new episodes and seasons).
import { $, $$, ago, app, esc, img } from "./util.js";
import { ic } from "./icons.js";
import { ME, S } from "./state.js";
import { api } from "./api.js";
import { topbar, wireTopbar } from "./sidebar.js";
import { playFile } from "./player/play.js";


// ---- alerts: new episodes and new seasons of shows this profile follows
const ALERTS = { n: 0 };
async function alertsRefresh() {
  if (!ME.profile || document.hidden) return;
  try { ALERTS.n = (await api("/api/alerts")).unread || 0; } catch (_) { return; }
  $$("[data-alertdot]").forEach((d) => { d.hidden = !ALERTS.n; d.textContent = ALERTS.n > 9 ? "9+" : String(ALERTS.n); });
}
export async function pageAlerts() {
  const n = S.ROUTE_N;
  app.innerHTML = topbar("alerts") + `<main class="page admin-page"><h1 class="large-title">Alerts</h1><div id="alBody"><div class="card skel" style="height:160px"></div></div></main>`;
  wireTopbar();
  const r = await api("/api/alerts");
  if (n !== S.ROUTE_N) return;
  const when = (t) => ago(t);
  const title = (x) => x.kind === "season" ? `Season ${x.season} of ${esc(x.name)} is out` : x.count > 1 ? `${x.count} new episodes of ${esc(x.name)}` : `New episode of ${esc(x.name)}`;
  $("#alBody").innerHTML = r.items.length ? `<div class="actions end" style="margin:0 0 12px"><button class="btn secondary small" id="alClear">Clear All</button></div>
      <div class="list al-list">${r.items.map((x) => `<div class="li al-item ${x.unread ? "unread" : ""}">
        <a class="al-art" href="#/title/${esc(x.title_id)}" tabindex="-1" aria-hidden="true">${x.poster ? `<img loading="lazy" decoding="async" src="${img(x.poster, 0, 160)}" alt="" data-fallback="hide">` : ""}</a>
        <span class="grow" style="display:block;white-space:normal;overflow:visible"><b>${title(x)}</b><br><span class="secondary">Season ${x.season}, episode ${x.episode}${x.ep_name ? ` · ${esc(x.ep_name)}` : ""} · ${esc(when(x.at))}</span></span>
        <button class="btn primary small" data-alplay="${esc(x.file_id)}" data-alname="${esc(x.name)}">${ic("play")} Play</button>
        <button class="round-btn sm" data-aldismiss="${esc(x.title_id)}" aria-label="Dismiss" title="Dismiss">${ic("trash")}</button></div>`).join("")}</div>`
    : `<div class="empty"><h2>No alerts</h2><p>When a new episode or a new season arrives for a show on your list, or one you've been watching, it shows up here.</p></div>`;
  $$("[data-alplay]").forEach((b) => (b.onclick = () => playFile(b.dataset.alplay, { name: b.dataset.alname })));
  $$("[data-aldismiss]").forEach((b) => (b.onclick = async () => { await api("/api/alerts/dismiss", { title_id: b.dataset.aldismiss }); pageAlerts(); }));
  const clr = $("#alClear"); if (clr) clr.onclick = async () => { await api("/api/alerts/dismiss", {}); pageAlerts(); };
  // Looking at them is what reads them
  setTimeout(() => { if (n === S.ROUTE_N) api("/api/alerts/read", {}).then(alertsRefresh).catch(() => {}); }, 1500);
}

export function start_alerts() {
  setInterval(alertsRefresh, 90000);
  setTimeout(alertsRefresh, 5000);
}
