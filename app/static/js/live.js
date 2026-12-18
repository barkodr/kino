// Live TV: channels, guide, favourites, recordings.
import { $, $$, TV, WW, app, bytes, esc, hue, img } from "./util.js";
import { ic } from "./icons.js";
import { ME, S, hooks, isAdmin, kidsMode, pl } from "./state.js";
import { closeSheet, confirmSheet, sheet, toast } from "./ui.js";
import { api } from "./api.js";
import { liveChrome, loadHls, wakeUi } from "./player/core.js";
import { keyboardOnDemand, searchField, wireSearch } from "./searchfield.js";
import { liveUrl, useNative } from "./player/caps.js";
import { spinner } from "./player/loader.js";
import { topbar, wireTopbar } from "./sidebar.js";
import { openEmbed, playLive } from "./live_player.js";
import { closePlayer } from "./player/session.js";



// ---------------------------------------------------------- live tv
// Channels from the IPTV playlists the admin added (english first, the UK then the US), and live rows from addons.
// Channels plays straight away, and in the player up and down (or the channel buttons) flick through the ones
// around it. The Guide shows whats on over the next few hours for channels that have guide data
const LIVE_STATE = { group: "", country: "", q: "", fav: false };
const hm = (t) => new Date(t * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const flag = (c) => ({ uk: "UK", us: "US", fr: "France", de: "Germany", ie: "Ireland", ca: "Canada", au: "Australia", nz: "New Zealand" })[c] || (c ? c.toUpperCase() : "");
let LIVE_LIST = [];
// With a filter or search on the count says how many are showing, the whole library number only means something unfiltered
const liveCount = (m) => { const f = LIVE_STATE.fav || LIVE_STATE.group || LIVE_STATE.country || LIVE_STATE.q; return f ? `${m.channels.length}${m.next ? "+" : ""} working` : `${m.total} working`; };
const chanCard = (c, i) => {
  const pr = c.now ? Math.min(1, Math.max(0, (Date.now() / 1000 - c.now.start) / (c.now.stop - c.now.start))) : null;
  return `<div class="ch-cell"><button class="ch-card" data-ch="${i}" data-cid="${esc(c.id)}" aria-label="${esc(c.name)}${c.now ? ", " + esc(c.now.title) : ""}">
      <span class="ch-logo">${c.logo ? `<img loading="lazy" decoding="async" src="${img(c.logo, 1, 240)}" alt="" data-fallback="initials" data-ini="${esc(c.name.slice(0, 2))}">` : `<b class="ch-ph">${esc(c.name.slice(0, 2))}</b>`}</span>
      <span class="ch-body"><b class="ch-name">${esc(c.name)}</b>
        <span class="ch-now">${c.now ? esc(c.now.title) : esc([c.group, flag(c.country)].filter(Boolean).join(" · "))}</span>
        ${pr != null ? `<span class="ch-bar"><i style="width:${pr * 100}%"></i></span>` : ""}
        ${c.next ? `<span class="ch-next">${hm(c.next.start)} ${esc(c.next.title)}</span>` : ""}</span></button>
      <button class="ch-opt" data-opt="${i}" aria-label="More for ${esc(c.name)}" title="Favourite, Record">${ic("more")}</button></div>`;
};

export async function pageLive(mode) {
  const n = S.ROUTE_N;
  const st = LIVE_STATE, guide = mode === "guide";
  const qs = () => [st.fav && "fav=1", st.group && "group=" + encodeURIComponent(st.group), st.country && "country=" + encodeURIComponent(st.country), st.q && "q=" + encodeURIComponent(st.q)].filter(Boolean).join("&");
  const r = await api("/api/live?" + qs());
  if (n !== S.ROUTE_N) return;
  const tabs = `<div class="live-tabs" role="tablist"><a class="${!mode ? "on" : ""}" href="#/live" role="tab">${ic("live")} Channels</a><a class="${guide ? "on" : ""}" href="#/live/guide" role="tab">${ic("guide")} TV Guide</a>${!kidsMode() ? `<a class="${mode === "rec" ? "on" : ""}" href="#/live/rec" role="tab">${ic("download")} Recordings</a>` : ""}</div>`;
  if (mode === "rec") {
    app.innerHTML = topbar("live") + `<main class="page live-page"><div class="live-head"><h1 class="large-title">Live TV</h1>${tabs}</div><div id="recList"></div></main>`;
    wireTopbar();
    return drawRecordings();
  }
  app.innerHTML = topbar("live") + `<main class="page live-page">
      <div class="live-head"><h1 class="large-title">Live TV</h1>${tabs}</div>
      ${!r.total && !r.addon_rows.length && !r.embeds.length && !st.fav && !st.q ? `<div class="empty"><h2>No channels yet</h2><p>${isAdmin() ? "Add an IPTV playlist (M3U) in Settings under Live TV, or install an addon with live channels." : "Ask the admin to add some channels."}</p>${isAdmin() ? `<a class="btn secondary small" href="#/settings">Open Settings</a>` : ""}</div>` : `
      <div class="live-filters">
        ${r.countries.length > 1 ? `<label class="live-sel"><span class="sr">Country</span><select class="plain" id="lvCountry" aria-label="Country"><option value="">All Countries</option>${r.countries.map((x) => `<option value="${esc(x)}" ${st.country === x ? "selected" : ""}>${esc(flag(x))}</option>`).join("")}</select></label>` : ""}
        ${r.groups.length > 1 || r.fav_count ? `<label class="live-sel"><span class="sr">Category</span><select class="plain" id="lvGroup" aria-label="Category"><option value="">All Categories</option>${r.fav_count ? `<option value="__fav" ${st.fav ? "selected" : ""}>★ Favourites</option>` : ""}${r.groups.map((x) => `<option value="${esc(x)}" ${st.group === x && !st.fav ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>` : ""}
      </div>
      ${guide ? `<div id="guide" class="guide"></div>` : `
      ${searchField({ form: "lsForm", input: "lsq", cls: "live-search", label: "Find a channel", placeholder: "Find a channel", value: st.q })}
      <div id="favRow"></div>
      <div id="liveRows"></div>
      <section class="section"><h2 class="section-title">${st.fav ? "Favourites" : st.group || st.country ? esc([flag(st.country), st.group].filter(Boolean).join(" ")) : "Channels"} <span class="from" id="chCount">${r.total ? liveCount(r) : ""}</span></h2>
        <div class="ch-grid" id="chGrid">${r.channels.map(chanCard).join("")}</div>
        <div class="grid-more" id="chMore" ${r.next ? "" : "hidden"}><span class="spin small"></span></div></section>`}`}
    </main>`;
  wireTopbar();
  LIVE_LIST = r.channels.slice();
  const lc = $("#lvCountry"), lg = $("#lvGroup");
  if (lc) lc.onchange = () => { st.country = lc.value; hooks.route(); };
  if (lg) lg.onchange = () => { st.fav = lg.value === "__fav"; st.group = st.fav ? "" : lg.value; hooks.route(); };
  if (guide) return drawGuide(qs(), n);
  const grid = $("#chGrid");
  if (!grid) return;
  grid.addEventListener("click", (e) => {
    const o = e.target.closest("[data-opt]");
    if (o) return liveOptions(LIVE_LIST[Number(o.dataset.opt)], null, o);
    const b = e.target.closest("[data-ch]"); if (b) playLive(LIVE_LIST[Number(b.dataset.ch)], LIVE_LIST);
  });
  let next = r.next, busy = false, t, qn = 0;
  // Searching only redraws the channels, so the box keeps focus while you type
  const find = async () => {
    const my = ++qn;
    const m = await api("/api/live?" + qs()).catch(() => null);
    if (!m || my !== qn || n !== S.ROUTE_N || !$("#chGrid")) return;
    LIVE_LIST = m.channels.slice();
    grid.innerHTML = m.channels.map(chanCard).join("") || `<p class="secondary">No channels called that.</p>`;
    next = m.next;
    $("#chMore").hidden = !next;
    $("#chCount").textContent = m.total ? liveCount(m) : "";
    $("#liveRows").hidden = !!st.q;
  };
  keyboardOnDemand($("#lsq"));
  wireSearch($("#lsForm"));
  $("#lsq").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { st.q = e.target.value.trim(); find(); }, 300); });
  $("#lsForm").onsubmit = (e) => { e.preventDefault(); clearTimeout(t); st.q = $("#lsq").value.trim(); find(); };
  // More channels as you scroll down
  const more = async () => {
    // The page is gone (or redrawn) so this listener has nothing left to do, and must not touch the shared list
    if (!grid.isConnected || n !== S.ROUTE_N) { removeEventListener("scroll", more); return; }
    if (!next || busy || !$("#chMore") || $("#chMore").getBoundingClientRect().top > innerHeight * 1.6) return;
    busy = true;
    try {
      const m = await api(`/api/live?${qs()}&skip=${next}`);
      if (!grid.isConnected || n !== S.ROUTE_N) { busy = false; return; }
      const from = LIVE_LIST.length;
      LIVE_LIST.push(...m.channels);
      grid.insertAdjacentHTML("beforeend", m.channels.map((c, i) => chanCard(c, from + i)).join(""));
      next = m.next;
      if (!next) $("#chMore").hidden = true;
    } catch (_) {}
    busy = false;
  };
  window.addEventListener("scroll", more, { passive: true });
  grid.addEventListener("focusin", more);
  if (r.fav_count && !st.fav && !st.group && !st.country && !st.q) drawFavRow();
  // Live rows from addons (events, channels), each filled in when it arrives
  const rows = $("#liveRows");
  // Embed sources (a service's own player pages), a row each, live ones first
  if (!st.group && !st.country && !st.q && !st.fav) r.embeds.forEach(async (src) => {
    const sec = document.createElement("section");
    sec.className = "shelf";
    sec.setAttribute("aria-label", src.name);
    sec.innerHTML = `<h2 class="section-title">${esc(src.name)}</h2><div class="row wide">${Array.from({ length: 5 }, () => `<div class="sk sk-wide"></div>`).join("")}</div>`;
    rows.prepend(sec);
    try {
      const x = await api(`/api/live/embed/${src.id}`);
      if (!x.items.length) { sec.remove(); return; }
      $(".row", sec).innerHTML = x.items.map((it, i) => `<a class="tile landscape emb-tile" href="#/live" data-emb="${i}"><div class="art">${it.image ? `<img loading="lazy" decoding="async" src="${img(it.image, 0, WW())}" alt="" data-fallback="ph">` : `<div class="ph" style="--h:${hue(it.title)}">${esc(it.title)}</div>`}${it.live ? `<span class="tile-live">Live${it.score ? " " + esc(it.score) : ""}</span>` : ""}</div>
          <div class="cap">${esc(it.title)}</div><div class="sub">${esc([it.category, !it.live && it.when].filter(Boolean).join(" · "))}</div></a>`).join("");
      $(".row", sec).addEventListener("click", (e) => { const a = e.target.closest("[data-emb]"); if (!a) return; e.preventDefault(); openEmbed(x.items, Number(a.dataset.emb), src.name); });
    } catch (_) { sec.remove(); }
  });
  if (!st.group && !st.country && !st.q && !st.fav) r.addon_rows.forEach(async (row) => {
    const sec = document.createElement("section");
    sec.className = "shelf";
    sec.setAttribute("aria-label", row.title);
    sec.innerHTML = `<h2 class="section-title">${esc(row.title)} <span class="from">${esc(row.source || "")}</span></h2><div class="row wide">${Array.from({ length: 5 }, () => `<div class="sk sk-wide"></div>`).join("")}</div>`;
    rows.appendChild(sec);
    try {
      const x = await api(`/api/live/addon?id=${encodeURIComponent(row.id)}`);
      if (!x.items.length) { sec.remove(); return; }
      $(".row", sec).innerHTML = x.items.map((it) => liveTile(it)).join("");
    } catch (_) { sec.remove(); }
  });
}

// An addon's live item (a channel or an event) as a wide card that plays straight away
export const liveTile = (t) => `<a class="tile landscape" href="#/live" data-live="${esc(t.live_id)}" data-name="${esc(t.name)}"><div class="art">${t.background || t.poster ? `<img loading="lazy" decoding="async" src="${img(t.background || t.poster, 0, WW())}" alt="${esc(t.name)}" data-fallback="ph">` : `<div class="ph" style="--h:${hue(t.name)}">${esc(t.name)}</div>`}<span class="tile-live">Live</span></div>
      <div class="cap">${esc(t.name)}</div><div class="sub">${esc((t.genres || []).slice(0, 2).join(", ") || "Live")}</div></a>`;

async function drawGuide(qs, n) {
  const box = $("#guide");
  const start = Math.floor(Date.now() / 1000 / 1800) * 1800, hours = TV ? 2 : innerWidth <= 700 ? 1 : 3, span = hours * 3600;  // a phone has room for about an hour, at 3 hours a half hour programme was 25px wide and said "B.."
  const url = (skip) => `/api/live/guide?start=${start}&hours=${hours}&${qs}${skip ? "&skip=" + skip : ""}`;
  const r = await api(url(0));
  if (!$("#guide") || n !== S.ROUTE_N) return;
  if (!r.channels.length) { box.innerHTML = `<div class="empty"><h2>No guide for these channels</h2><p>The playlist didn't come with a guide, the admin can add an XMLTV guide link in Settings.</p></div>`; return; }
  LIVE_LIST = r.channels.slice();
  const pct = (t) => Math.max(0, Math.min(100, ((t - start) / span) * 100));
  const slots = Array.from({ length: hours * 2 }, (_, i) => start + i * 1800);
  const rowHtml = (c, i) => `<div class="g-row"><button class="g-ch" data-ch="${i}" data-cid="${esc(c.id)}" aria-label="${esc(c.name)}">${c.logo ? `<img loading="lazy" decoding="async" src="${img(c.logo, 1, 160)}" alt="" data-fallback="hide">` : ""}<span>${esc(c.name)}</span></button>
        <div class="g-line">${c.progs.map((p) => { const l = pct(p.start), w = pct(p.stop) - l; const on = p.start <= Date.now() / 1000 && p.stop > Date.now() / 1000;
        return w > 0.5 ? `<button class="g-prog ${on ? "on" : ""}" data-gp="${i}:${c.progs.indexOf(p)}" style="left:${l}%;width:${w}%" title="${esc(p.title)} ${hm(p.start)} to ${hm(p.stop)}"><b>${esc(p.title)}</b><span>${hm(p.start)}${p.sub ? " · " + esc(p.sub) : ""}</span></button>` : ""; }).join("") || `<span class="g-none">No guide</span>`}</div></div>`;
  box.innerHTML = `<div class="g-times"><span></span><div>${slots.map((t) => `<span style="left:${pct(t)}%">${hm(t)}</span>`).join("")}</div></div>
      ${r.channels.map(rowHtml).join("")}
      <div class="g-now" style="left:calc(var(--g-ch) + (100% - var(--g-ch)) * ${pct(Date.now() / 1000) / 100})"></div>`;
  box.addEventListener("click", (e) => {
    const g = e.target.closest("[data-gp]");
    if (g) { const [ci, pi] = g.dataset.gp.split(":").map(Number); return liveOptions(LIVE_LIST[ci], LIVE_LIST[ci].progs[pi], g); }
    const b = e.target.closest("[data-ch]"); if (b) playLive(LIVE_LIST[Number(b.dataset.ch)], LIVE_LIST);
  });
  // The server sends the guide 60 channels at a time, the rest come in as you scroll down like the Channels page
  let next = r.next, busy = false;
  if (!next) return;
  const sent = document.createElement("div");
  sent.className = "grid-more"; sent.id = "gMore";
  sent.innerHTML = `<span class="spin small"></span>`;
  box.insertAdjacentElement("afterend", sent);
  const more = async () => {
    if (!box.isConnected || n !== S.ROUTE_N) { removeEventListener("scroll", more); return; }
    if (!next || busy || sent.getBoundingClientRect().top > innerHeight * 1.6) return;
    busy = true;
    let ok = false;
    try {
      const m = await api(url(next));
      if (!box.isConnected || n !== S.ROUTE_N) { busy = false; return; }
      const from = LIVE_LIST.length;
      LIVE_LIST.push(...m.channels);
      $(".g-now", box).insertAdjacentHTML("beforebegin", m.channels.map((c, i) => rowHtml(c, from + i)).join(""));
      next = m.next;
      if (!next) sent.hidden = true;
      ok = true;
    } catch (_) {}
    busy = false;
    // A tall screen may still have the bottom in view after a batch
    if (ok && next) more();
  };
  addEventListener("scroll", more, { passive: true });
  box.addEventListener("focusin", more);
  more();
}

// Favourites at the top as little players: a fresh picture of whats on every minute, and on a computer the live
// picture itself (muted) while the mouse is over one. Tvs keep to pictures, a video per card is too much for them
// The little live picture and the picture refresh both belong to the row that is on screen, a new draw or a new page ends them
export function stopFavRow() {
  clearInterval(S.FAV_T); S.FAV_T = null;
  if (S.FAV_PV) { S.FAV_PV.h.destroy(); S.FAV_PV.v.remove(); S.FAV_PV = null; }
}
async function drawFavRow() {
  const box = $("#favRow");
  stopFavRow();
  const n = S.ROUTE_N;
  const m = await api("/api/live?fav=1").catch(() => null);
  if (!m || n !== S.ROUTE_N || !$("#favRow") || $("#favRow") !== box) return;
  if (!m.channels.length) { box.innerHTML = ""; return; }
  const favs = m.channels;
  const shot = (c) => `/api/live/${c.id}/thumb.jpg?m=${Math.floor(Date.now() / 60000)}`;
  // The star and the ··· sit on top of the picture as their own buttons (a button can't hold buttons)
  box.innerHTML = `<section class="shelf" aria-label="Favourites"><h2 class="section-title">★ Favourites</h2><div class="row wide fav-row">${favs.map((c, i) => {
    const pr = c.now ? Math.min(1, Math.max(0, (Date.now() / 1000 - c.now.start) / (c.now.stop - c.now.start))) : null;
    return `<div class="fav-cell"><button class="tile landscape fav-tile" data-fv="${i}" data-cid="${esc(c.id)}" aria-label="${esc(c.name)}${c.now ? ", " + esc(c.now.title) : ""}"><div class="art">
          <img class="fav-shot" src="${shot(c)}" alt="" data-fallback="hide">${c.logo ? `<img class="fav-logo" src="${img(c.logo, 1, 160)}" alt="" data-fallback="hide">` : ""}
          <span class="tile-live">Live</span>${pr != null ? `<div class="bar"><i style="width:${pr * 100}%"></i></div>` : ""}</div>
        <div class="cap">${esc(c.name)}</div><div class="sub">${esc(c.now ? c.now.title : c.group || "")}</div></button>
        <div class="fav-btns"><button class="fav-btn fav-star" data-fstar="${i}" aria-label="Remove ${esc(c.name)} from Favourites" title="Remove from Favourites">★</button><button class="fav-btn fav-dots" data-fopt="${i}" aria-label="More for ${esc(c.name)}" title="Record, Favourite">${ic("more")}</button></div></div>`;
  }).join("")}</div></section>`;
  const row = $(".fav-row", box);
  row.addEventListener("click", (e) => {
    const st = e.target.closest("[data-fstar]"); if (st) return setFav(favs[Number(st.dataset.fstar)], false);
    const o = e.target.closest("[data-fopt]"); if (o) return liveOptions(favs[Number(o.dataset.fopt)], null, o);
    const b = e.target.closest("[data-fv]"); if (b) playLive(favs[Number(b.dataset.fv)], favs);
  });
  S.FAV_T = setInterval(() => {
    if (!$("#favRow") || $("#favRow") !== box) return stopFavRow();
    $$(".fav-shot", box).forEach((im, i) => favs[i] && (im.src = shot(favs[i])));
  }, 60000);
  if (TV) return;
  row.addEventListener("mouseover", async (e) => {
    const b = e.target.closest("[data-fv]");
    if (!b || (S.FAV_PV && S.FAV_PV.b === b)) return;
    if (S.FAV_PV) { S.FAV_PV.h.destroy(); S.FAV_PV.v.remove(); S.FAV_PV = null; }
    try { await loadHls(); } catch (_) { return; }
    // The mouse may have moved on, or the row been redrawn, while hls.js was arriving
    if (!Hls.isSupported() || !b.isConnected || !b.matches(":hover") || S.FAV_PV) return;
    const v = document.createElement("video");
    v.className = "fav-video"; v.muted = true; v.playsInline = true;
    $(".art", b).appendChild(v);
    const h = new Hls({ liveSyncDurationCount: 2, maxBufferLength: 8, backBufferLength: 0, capLevelToPlayerSize: true });
    h.loadSource(liveUrl(favs[Number(b.dataset.fv)].id)); h.attachMedia(v);
    h.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => {}));
    S.FAV_PV = { b, v, h };
  });
  row.addEventListener("mouseleave", () => { if (S.FAV_PV) { S.FAV_PV.h.destroy(); S.FAV_PV.v.remove(); S.FAV_PV = null; } });
}

// Adds or removes a favourite and updates what's on screen without redrawing the whole page
async function setFav(ch, on) {
  try { await api(`/api/live/fav/${ch.id}`, on ? {} : undefined, on ? "POST" : "DELETE"); }
  catch (e) { return toast(e.message, 4000); }
  ch.fav = on;
  LIVE_LIST.forEach((c) => { if (c.id === ch.id) c.fav = on; });
  toast(on ? "Added to Favourites" : "Removed from Favourites");
  if (!location.hash.startsWith("#/live") || location.hash.includes("guide")) return;
  if (LIVE_STATE.fav && !on) return hooks.route();
  const hadFocus = document.activeElement && document.activeElement.closest && document.activeElement.closest("#favRow");
  await drawFavRow();
  if (hadFocus) { const f = $("#favRow .fav-tile") || $("#chGrid .ch-card"); if (f) f.focus(); }
}

// A small menu that opens right next to the button it came from (not a full screen sheet), moves up or left when it would
// run off the screen, and closes on a tap outside, Back or Escape. Focus goes to the first item for the remote
let POP = null;
export function closePop(refocus = true) {
  if (!POP) return false;
  const { el, anchor, off } = POP;
  POP = null;
  el.remove(); off();
  if (refocus && anchor && anchor.isConnected && anchor.focus) anchor.focus({ preventScroll: true });
  return true;
}
function popMenu(anchor, html) {
  closePop(false);
  const el = document.createElement("div");
  el.className = "menu drop pop"; el.setAttribute("role", "menu"); el.innerHTML = html;
  document.body.appendChild(el);
  const place = () => {
    const r = anchor.getBoundingClientRect(), vw = innerWidth, vh = innerHeight, m = TV ? 27 : 8;  // a tv crops the edges
    el.style.maxWidth = Math.min(320, vw - 2 * m) + "px";
    const w = el.offsetWidth, h = el.offsetHeight;
    let left = r.right - w;                       // lines up with the button's right edge
    if (r.width > 160) left = r.left;             // a wide thing (a programme), lines up with its left edge
    left = Math.max(m, Math.min(left, vw - w - m));
    const below = vh - r.bottom - m, above = r.top - m;
    let top = h <= below || below >= above ? r.bottom + 6 : r.top - h - 6;
    top = Math.max(m, Math.min(top, vh - Math.min(h, vh - 2 * m) - m));
    el.style.left = left + "px"; el.style.top = top + "px";
    el.style.maxHeight = vh - 2 * m + "px";
  };
  place();
  const away = (e) => { if (!el.contains(e.target) && e.target !== anchor && !anchor.contains(e.target)) closePop(false); };
  const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); closePop(); } };
  // Scrolling or resizing moves the menu with its button (it only closes if the button scrolled out of sight)
  const gone = (e) => {
    if (e && e.target && el.contains(e.target)) return;
    const r = anchor.getBoundingClientRect();
    if (!anchor.isConnected || r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return closePop(false);
    place();
  };
  document.addEventListener("pointerdown", away, true);
  document.addEventListener("keydown", key, true);
  addEventListener("resize", gone);
  addEventListener("scroll", gone, true);
  POP = { el, anchor, off: () => { document.removeEventListener("pointerdown", away, true); document.removeEventListener("keydown", key, true); removeEventListener("resize", gone); removeEventListener("scroll", gone, true); } };
  anchor.setAttribute("aria-haspopup", "true");
  setTimeout(() => { const f = $(".mi", el); if (f) f.focus({ preventScroll: true }); }, 30);
  return el;
}

// A channel's options (or a programme's, from the guide): watch, favourite, record
function liveOptions(ch, prog, anchor) {
  if (!ch) return;
  // Pressing the button of a menu thats already open closes it. The outside press check skips the button its self, so without
  // this the click just opened the same menu again and it looked like nothing happened
  if (anchor && POP && POP.anchor === anchor) return void closePop();
  const now = Date.now() / 1000, on = prog && prog.start <= now && prog.stop > now, later = prog && prog.start > now;
  const isChan = String(ch.id).startsWith("c");
  const cur = !prog && ch.now ? ch.now : null;
  const head = `<div class="pop-head"><b>${esc(prog ? prog.title : ch.name)}</b><span class="secondary">${esc(prog ? `${ch.name} · ${hm(prog.start)} to ${hm(prog.stop)}` : cur ? `Now: ${cur.title}, until ${hm(cur.stop)}` : ch.group || "Live")}</span>
        ${prog && prog.desc ? `<span class="secondary pop-desc">${esc(prog.desc.slice(0, 140))}</span>` : ""}</div>`;
  const body = `${!later ? `<button class="mi" role="menuitem" data-o="watch">${ic("play")} Watch</button>` : ""}
        ${!kidsMode() ? (prog ? `<button class="mi" role="menuitem" data-o="recprog">${ic("download")} Record ${on ? "the Rest of This" : "This Programme"}</button>`
        : `${cur ? `<button class="mi" role="menuitem" data-o="reccur">${ic("download")} Record ${esc(cur.title.slice(0, 40))}</button>` : ""}<button class="mi" role="menuitem" data-o="rec60">${ic("download")} Record the Next Hour</button><button class="mi" role="menuitem" data-o="rec120">${ic("download")} Record the Next 2 Hours</button>`) : ""}
        ${isChan ? `<button class="mi" role="menuitem" data-o="fav">${ch.fav ? "★ Remove from Favourites" : "☆ Add to Favourites"}</button>` : ""}`;
  const el = anchor ? popMenu(anchor, head + body) : null;
  const root = el || sheet(`<div class="src-head"><div><h2>${esc(prog ? prog.title : ch.name)}</h2></div></div><div class="opt-list">${body}</div>`).el;
  const done = () => (el ? closePop(false) : closeSheet());
  const rec = async (b) => {
    try { const r = await api("/api/live/record", { cid: ch.id, channel: ch.name, ...b }); done(); toast(r.now ? "Recording to the Storage Box" : "Recording scheduled", 3500); }
    catch (e) { toast(e.message, 5000); }
  };
  $$("[data-o]", root).forEach((b) => (b.onclick = async () => {
    const o = b.dataset.o;
    if (o === "watch") { done(); playLive(ch, LIVE_LIST.includes(ch) ? LIVE_LIST : [ch]); }
    else if (o === "recprog") rec({ title: prog.title, start: prog.start, stop: prog.stop });
    else if (o === "reccur") rec({ title: cur.title, start: cur.start, stop: cur.stop });
    else if (o === "rec60") rec({ minutes: 60 });
    else if (o === "rec120") rec({ minutes: 120 });
    else if (o === "fav") { done(); setFav(ch, !ch.fav); }
  }));
}

// Recordings on the Storage Box: whats recording, whats coming up, and what's done
async function drawRecordings() {
  const box = $("#recList");
  const r = await api("/api/live/recordings").catch(() => ({ recordings: [] }));
  if (!$("#recList") || $("#recList") !== box) return;
  const label = { recording: "Recording", scheduled: "Scheduled", done: "", stopped: "Stopped early", failed: "Failed" };
  box.innerHTML = r.recordings.length ? `<div class="list rec-list">${r.recordings.map((x) => `<div class="li rec">
        <span class="grow"><b>${esc(x.title)}</b>${label[x.state] ? ` <span class="badge ${x.state === "recording" ? "rec-on" : x.state === "failed" ? "warn" : ""}">${label[x.state]}</span>` : ""}<br>
          <span class="secondary">${esc(x.channel)} · ${esc(new Date(x.start * 1000).toLocaleDateString([], { day: "numeric", month: "short" }))} ${hm(x.start)} to ${hm(x.stop)}${x.size ? " · " + bytes(x.size) : ""}${x.error ? " · " + esc(x.error) : ""}</span></span>
        ${x.playable ? `<button class="round-btn sm" data-rplay="${x.id}" aria-label="Play ${esc(x.title)}">${ic("play")}</button>` : ""}
        ${x.state === "recording" || x.state === "scheduled" ? `<button class="btn secondary small" data-rstop="${x.id}">${x.state === "recording" ? "Stop" : "Cancel"}</button>` : ""}
        <button class="round-btn sm" data-rdel="${x.id}" aria-label="Delete ${esc(x.title)}">${ic("trash")}</button></div>`).join("")}</div>`
    : `<div class="empty"><h2>No recordings yet</h2><p>Open a channel's options (the ··· next to it) or pick a programme in the TV Guide to record it to the Storage Box.</p></div>`;
  $$("[data-rplay]", box).forEach((b) => (b.onclick = () => playRecording(r.recordings.find((x) => String(x.id) === b.dataset.rplay))));
  $$("[data-rstop]", box).forEach((b) => (b.onclick = async () => { await api(`/api/live/recordings/${b.dataset.rstop}/stop`, {}).catch((e) => toast(e.message)); drawRecordings(); }));
  $$("[data-rdel]", box).forEach((b) => (b.onclick = async () => {
    if (!(await confirmSheet("Delete this recording?", "It's removed from the Storage Box.", "Delete"))) return;
    await api(`/api/live/recordings/${b.dataset.rdel}`, undefined, "DELETE").catch((e) => toast(e.message)); drawRecordings();
  }));
  if (r.recordings.some((x) => x.state === "recording" || x.state === "scheduled")) setTimeout(() => { if ($("#recList") === box) drawRecordings(); }, 15000);
}

function playRecording(x) {
  if (!x) return;
  const url = `/api/live/recordings/${x.id}/file`;
  if (useNative()) {
    window.KinoAndroid.playNative(JSON.stringify({ fid: "r" + x.id, url, title: x.title, sub: x.channel, base: location.origin, ua: navigator.userAgent, start: 0, duration: 0,
      art: { background: null, logo: null }, video: {}, subs: [], audioN: 0, isStream: false, moreSources: false, autoplay: false, loadStats: false, subSize: "m" }));
    S.NATIVE = { fid: "r" + x.id, info: { recording: true, prefs: {} }, opts: {}, live: { rec: true } };
    return;
  }
  closePlayer(true);
  clearInterval(S.HERO_T);
  pl.el.hidden = false;
  document.body.style.overflow = "hidden";
  liveChrome();
  pl.info = { recording: true, id: "r" + x.id, name: x.title, prefs: (ME.profile && ME.profile.prefs) || {}, subs: [], audio: [], stream: false, duration: 0 };
  $("#pTitle").textContent = x.title;
  $("#pSub").textContent = x.channel;
  pl.mode = "direct";
  spinner(true);
  pl.v.src = url;
  pl.v.play().catch(() => {});
  wakeUi();
}

export function start_live() {
  document.addEventListener("click", (e) => {
    const em = e.target.closest("[data-embs]");
    if (em) { e.preventDefault(); const x = S.SEARCH_EMBEDS[Number(em.dataset.embs)]; if (x) openEmbed([x], 0, x.source); return; }
    const a = e.target.closest("[data-live]");
    if (!a) return;
    e.preventDefault();
    playLive({ id: a.dataset.live, name: a.dataset.name || "Live" }, null);
  });
}
