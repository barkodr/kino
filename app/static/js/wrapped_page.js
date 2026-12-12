// Kino Wrapped page and offer.
import { $, TV, app, esc, img } from "./util.js";
import { AV, LOGO_BASE } from "./icons.js";
import { ME, S, pl } from "./state.js";
import { sheet, toast } from "./ui.js";
import { api } from "./api.js";


// ---------------------------------------------------------- kino wrapped
// A monthly look back (own watching only), the slides live in wrapped.js and wrapped.css which also run the public share page. Offered once a month
// in a small card on Home, never in the middle of anything, and always there under the profile menu
let WRAPPED = null, WRAP_P = null, WRAP_OFFER = false;
const loadWrapped = () => {
  if (window.KinoWrapped) return Promise.resolve();
  if (WRAP_P) return WRAP_P;
  return (WRAP_P = new Promise((ok, no) => {
    const vm = /\/static\/v\/([^/]+)\//.exec((document.querySelector('script[src*="app.js"]') || {}).src || "");
    const q = vm ? "?v=" + vm[1] : "";
    const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/static/wrapped.css" + q; document.head.appendChild(l);
    const sc = document.createElement("script");
    sc.src = "/static/wrapped.js" + q;
    sc.onload = () => ok();
    sc.onerror = () => { WRAP_P = null; sc.remove(); no(new Error("Couldn't load Wrapped")); };
    document.head.appendChild(sc);
  }));
};
export function closeWrapped() {
  if (WRAPPED) { try { WRAPPED.destroy(); } catch (_) {} WRAPPED = null; }
  const h = $("#kwHost"); if (h) h.remove();
  const o = $(".kw-offer"); if (o) o.remove();
}
export async function pageWrapped(arg) {
  const n = S.ROUTE_N;
  // A loading screen straight away (its own styles inline, the Wrapped files aren't here yet), the first time a month is made it can take a few seconds
  const host = document.createElement("div");
  host.id = "kwHost";
  host.style.cssText = "position:fixed;inset:0;z-index:400;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;color:#fff;font:700 19px -apple-system,BlinkMacSystemFont,'Helvetica Neue',Arial,sans-serif;text-align:center;padding:24px;background:radial-gradient(120% 90% at 50% 0%,#3b3a9e 0%,#08080d 70%)";
  host.innerHTML = `<div class="spin" style="width:64px;height:64px;border-width:4px"></div><div id="kwMsg">Getting your Wrapped ready</div>`;
  document.body.appendChild(host);
  const msgs = ["Counting up your hours", "Finding your top picks", "Working out your busiest night", "Looking for your streaks", "Writing your personality card"];
  let mi = 0;
  const mt = setInterval(() => { const m = $("#kwMsg"); if (m) m.textContent = msgs[mi++ % msgs.length] + "..."; else clearInterval(mt); }, 1700);
  const idx = await api("/api/wrapped").catch(() => ({ periods: [] }));
  if (n !== S.ROUTE_N) { clearInterval(mt); return; }
  const per = /^\d{4}-\d{2}$/.test(arg) ? arg : (idx.periods.find((p) => p.done) || idx.periods[0] || {}).period;
  if (!per) {
    clearInterval(mt); host.remove();
    app.innerHTML = `<main class="page"><h1 class="large-title">Kino Wrapped</h1><div class="empty"><h2>Nothing to wrap up yet</h2><p>Watch a bit more and your first Wrapped will show up here at the end of the month.</p></div></main>`;
    return;
  }
  const [, d] = await Promise.all([loadWrapped().catch(() => null), api(`/api/wrapped/${per}`).catch((e) => { toast(e.message, 4000); return null; })]);
  clearInterval(mt);
  if (n !== S.ROUTE_N) { host.remove(); return; }
  if (!d || !window.KinoWrapped) { host.remove(); history.length > 1 ? history.back() : (location.hash = "#/home"); return; }
  api("/api/wrapped/seen", { period: per, action: "open" }).catch(() => {});
  host.removeAttribute("style");
  // The picture the link shows in WhatsApp and the like: your profile picture, name, month, personality and top posters, drawn here and sent up
  const avatarFor = (pr) => {
    const v = (pr && pr.image) || "";
    if (v.startsWith("logo|")) { const [, slug, hx] = v.split("|"); return { img: img(LOGO_BASE + slug + ".svg"), bg: "#" + hx }; }
    if (v.startsWith("img|")) return { img: img(v.slice(4), 0, 240) };
    const a = AV[pr ? pr.icon : 0] || AV[0];
    return { svg: a[3], a: a[1], b: a[2] };
  };
  const sendCard = async (hide) => {
    try {
      const blob = await Promise.race([KinoWrapped.card({ ...d, name: hide ? null : d.name }, { avatar: hide ? null : avatarFor(ME.profile), img: (t) => img(t.poster, 0, 342), bg: (t) => img(t.background, 0, 640) }), new Promise((_, no) => setTimeout(() => no(new Error("slow")), 8000))]);
      await fetch(`/api/wrapped/${per}/card`, { method: "POST", headers: { "X-Kino": "1", "Content-Type": "image/jpeg" }, body: blob, credentials: "same-origin" });
    } catch (_) {}
  };
  const share = { can: d.can_share, state: d.share, create: async (hide) => { const r = await api(`/api/wrapped/${per}/share`, { hide_name: !!hide }); await sendCard(hide); return { ...r, views: (share.state || {}).views || 0 }; },
                  remove: () => api(`/api/wrapped/${per}/share`, null, "DELETE") };
  if (d.share) setTimeout(() => sendCard(d.share.hide_name), 1500);  // a link made before the banner existed gets its picture the next time it is opened here
  WRAPPED = KinoWrapped.mount(host, d, { tv: TV, img: (t) => img(t.poster, 0, 342), bg: (t) => img(t.background, 0, 640), periods: idx.periods, share,
    onPeriod: (p) => { location.replace("#/wrapped/" + p); },
    onClose: () => { history.length > 1 ? history.back() : (location.hash = "#/home"); } });
}
export async function wrappedOffer() {
  if (WRAP_OFFER || !ME.profile || !pl.el.hidden || document.querySelector(".kw")) return;
  // On a TV the box takes the remote's focus, so it waits for a pause in the presses. It came up in the middle of moving down the rows and the
  // next Down went into the box instead of the row below
  if (TV && performance.now() - S.KEY_AT < 3000) { const n = S.ROUTE_N; setTimeout(() => { if (n === S.ROUTE_N) wrappedOffer(); }, 3000); return; }
  WRAP_OFFER = true;
  let idx;
  try { idx = await api("/api/wrapped"); } catch (_) { return; }
  const p = idx.popup;
  if (!p || (location.hash || "#/home").split("?")[0] !== "#/home" || !pl.el.hidden) { WRAP_OFFER = false; return; }
  try { await loadWrapped(); } catch (_) { return; }
  // Play was pressed while that loaded: the offer waits for another time, it used to come up over the loading screen and take the remote
  if (!pl.el.hidden || (location.hash || "#/home").split("?")[0] !== "#/home") { WRAP_OFFER = false; return; }
  api("/api/wrapped/seen", { period: p.period, action: "shown" }).catch(() => {});
  const month = p.label.split(" ")[0];
  if (TV) {
    // A card floating in the corner can't be reached with a remote, so on a TV it is a proper box the remote lands on (Back is the same as Not Now)
    const sh = sheet(`<h2>Your ${esc(month)} Kino Wrapped is ready</h2><p class="secondary">See what you watched, and your watching personality. Takes a minute.</p>
        <div class="actions end"><button class="btn secondary" data-no>Not Now</button><button class="btn primary" data-see>See It</button></div>`, { onClose: () => {} });
    $("[data-no]", sh.el).onclick = () => { sh.close(); api("/api/wrapped/seen", { period: p.period, action: "dismiss" }).catch(() => {}); };
    $("[data-see]", sh.el).onclick = () => { sh.close(); location.hash = "#/wrapped/" + p.period; };
    setTimeout(() => { const b = $("[data-see]", sh.el); if (b) b.focus({ preventScroll: true }); }, 80);
    return;
  }
  const el = document.createElement("div");
  el.className = "kw-offer";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Kino Wrapped");
  el.innerHTML = `<b>Your ${esc(month)} Kino Wrapped is ready</b><p>See what you watched, and your watching personality. Takes a minute.</p>
      <div class="kw-actions"><button class="kw-btn" data-see>See it</button><button class="kw-btn ghost" data-no>Not now</button></div>`;
  document.body.appendChild(el);
  const gone = () => el.remove();
  $("[data-see]", el).onclick = () => { gone(); location.hash = "#/wrapped/" + p.period; };
  $("[data-no]", el).onclick = () => { gone(); api("/api/wrapped/seen", { period: p.period, action: "dismiss" }).catch(() => {}); };
  if (TV) { const a = document.activeElement; if (!a || a === document.body || a === S.AUTO_FOCUS) $("[data-see]", el).focus({ preventScroll: true }); }
}