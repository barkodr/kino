// The Home page, hero, shelves.
import { $, $$, LITE, LW, TV, app, bytes, epLabel, esc, hue, img, rate, reduceMotion } from "./util.js";
import { ic } from "./icons.js";
import { S, hooks, isAdmin } from "./state.js";
import { toast } from "./ui.js";
import { api } from "./api.js";
import { startPoll } from "./poll.js";
import { BLANK } from "./tv.js";
import { extHref, metaLine, posterTile, wideTile } from "./tiles.js";
import { splashOff, splashUp } from "./player/loader.js";
import { topbar, updateSyncChip, wireTopbar } from "./sidebar.js";
import { playEpisode } from "./player/play2.js";
import { playFile } from "./player/play.js";
import { HOME_CONT, freshShelf, homeWatch, ownCard, ownNote, wireHomeCards } from "./home_own.js";


// ---------------------------------------------------------- home
export async function pageHome() {
  const n = S.ROUTE_N;
  const h = await api("/api/home");
  if (n !== S.ROUTE_N) return;
  if (h.empty) {
    app.innerHTML = topbar("home") + `<main class="page"><div class="empty">
        <h2>${h.scanning ? "Scanning your Storage Box" : !h.mounted ? "The Storage Box isn't connected" : "Nothing here yet"}</h2>
        <p>${h.error ? esc(h.error) : h.scanning ? "This takes a moment the first time." : isAdmin() ? "Install an addon in Settings to browse and stream, or videos show up here once the sync has downloaded them." : "Nothing has been set up to watch yet, ask the admin."}</p>
        ${isAdmin() ? `<div class="actions" style="justify-content:center"><a class="btn secondary small" href="#/settings">Open Settings</a><a class="btn secondary small" href="#/sync">Open Sync</a></div>` : ""}</div></main>`;
    wireTopbar();
    clearTimeout(S.SCAN_T);
    if (h.scanning) S.SCAN_T = setTimeout(() => location.hash === "#/home" && hooks.route(), 4000);
    return;
  }
  const heroes = h.hero;
  app.innerHTML = topbar("home") + `
      ${!h.mounted ? `<div class="banner" role="status">The Storage Box isn't connected right now, it's being reconnected automatically.</div>` : ""}
      ${h.storage && h.storage.warn && isAdmin() ? `<a class="banner warn" href="#/server" aria-live="polite">${ic("info")} The Storage Box is ${Math.round(h.storage.pct)}% full, ${bytes(h.storage.free)} left. <b>Review what to clear</b></a>` : ""}
      <section class="hero" id="hero" aria-roledescription="carousel" aria-label="Featured">
        ${heroes.map((t, i) => heroSlide(t, i)).join("")}
        ${heroes.length > 1 ? `<div class="hero-dots glass" role="tablist">${heroes.map((t, i) => `<button role="tab" aria-selected="${i === 0}" aria-label="Show ${esc(t.name)}" data-dot="${i}"><i></i></button>`).join("")}</div>` : ""}
      </section>
      <main class="page under-hero" style="padding-top:8px">
        ${h.shelves.map((s) => s.style === "fresh" ? freshShelf(s) : `<section class="shelf" ${s.style === "continue" ? 'data-own="continue"' : ""} aria-label="${esc(s.title)}"><h2 class="section-title">${esc(s.title)}${s.source ? ` <span class="from">${esc(s.source)}</span>` : ""}${TV && s.style === "continue" ? ` <span class="from">Hold OK to remove</span>` : ""}${s.more ? ` <a href="${esc(s.more)}">See All</a>` : ""}</h2>
          <div class="row ${s.style === "poster" ? "posters" : "wide"}${TV && s.style === "continue" ? " tvc-row" : ""}" ${s.next != null ? `data-shelf="${esc(s.id)}" data-next="${esc(s.next)}" data-style="${esc(s.style)}"` : ""} ${s.pending ? "data-pending" : ""}>${s.pending ? Array.from({ length: 8 }, () => `<div class="sk ${s.style === "poster" ? "sk-poster" : "sk-wide"}"></div>`).join("") : ""}${s.items.map((t) => s.style === "poster" ? posterTile(t) : s.style === "continue" ? ownCard(s, t) : wideTile(t)).join("")}${s.ends ? s.ends.map((e) => moreCard(e.href, s.style === "poster", e.label)).join("") : TV && s.more ? moreCard(s.more, s.style === "poster", s.more === "#/shows" ? "All TV Shows" : "All Movies") : ""}</div></section>`).join("")}
      </main>`;
  wireTopbar();
  startHero(heroes.length);
  growShelves(app);

  HOME_CONT.clear();
  h.shelves.forEach(ownNote);
  wireHomeCards(app);
  homeWatch(n, h.refreshing);
  app.querySelectorAll("[data-heroplay]").forEach((b) => (b.onclick = async () => {
    // The hero is made from the catalogs now, so most slides are addon titles: a film plays straight from its sources, a show opens its
    // page (that works out which episode to start)
    const x = b.dataset.heroext ? heroes.find((h) => h.ext === b.dataset.heroext) : null;
    if (x) {
      if (x.kind === "movie") return playEpisode(x.imdb, null, "movie", { art: { background: x.background, logo: x.logo }, name: x.name });
      location.hash = extHref(x);
      return;
    }
    const tok = splashUp(null, "", "Getting the file ready", 2);
    const t = await api(`/api/title/${b.dataset.heroplay}`).catch((er) => { if (tok === S.PLAY_N) splashOff(); toast(er.message, 5000); return null; });
    if (!t || tok !== S.PLAY_N) return;
    const f = nextUp(t);
    if (f) playFile(f.id, { title: t, from: f.progress ? f.progress.pos : 0, chain: true }); else splashOff();
  }));
  if (isAdmin()) startPoll(pollHomeSync, 5000);
}

// On a tv the See All link at the top is hard to reach, so rows end with a card that does the same
const moreCard = (href, poster, label) => `<a class="tile more-card ${poster ? "poster" : "landscape"}" href="${href}"><div class="art"><span class="more-in">${ic("chevronR")}<b>${esc(label)}</b></span></div><div class="cap">&nbsp;</div></a>`;

// Home rows start with the first batch and fetch more as you get near the end of one, so a row can go on for
// hundreds of titles. On a tv the View More card stays at the end
function growShelves(root) {
  $$(".row[data-shelf]", root).forEach((row) => {
    let busy = false;
    const more = async () => {
      if (busy || !row.dataset.next || !row.isConnected) return;
      if (row.scrollWidth - row.scrollLeft - row.clientWidth > row.clientWidth * 1.5) return;
      busy = true;
      try {
        const r = await api(`/api/shelf?id=${encodeURIComponent(row.dataset.shelf)}&skip=${row.dataset.next}`);
        if (row.hasAttribute("data-pending")) {
          // A row that was still loading when Home opened: in it goes, or off it comes if the addon had nothing
          if (r.retry) { busy = false; setTimeout(more, 8000); return; }
          if (r.items.length < 3) { row.closest("section").remove(); return; }
          row.removeAttribute("data-pending");
          $$(".sk", row).forEach((x) => x.remove());
        }
        const html = r.items.map((t) => (row.dataset.style === "wide" ? wideTile(t) : posterTile(t))).join("");
        const card = $(".more-card", row);
        if (card) card.insertAdjacentHTML("beforebegin", html); else row.insertAdjacentHTML("beforeend", html);
        if (r.next) row.dataset.next = r.next; else delete row.dataset.next;
      } catch (_) {}
      busy = false;
    };
    row.addEventListener("scroll", more, { passive: true });
    row.addEventListener("focusin", more);
    // Rows still loading, and short ones that cant be scrolled yet, ask for more straight away
    if (row.hasAttribute("data-pending") || row.scrollWidth <= row.clientWidth * 1.5) more();
  });
}

// Floating back button on title pages, phones dont have the sidebar to get out with
export const backBtn = () => `<button class="page-back glass" data-goback aria-label="Back">${ic("back")}</button>`;

// Hero artwork. Wide art on most screens, the poster on portrait phones so it isn't cropped to a thin strip
// The big art gets asked for at about the size of the screen, the server only has a few sizes so this picks one of those
// (and full size on a really wide screen)
const HW = () => {
  if (LITE) return 1280;
  const need = (innerWidth * (devicePixelRatio || 1)) / 1.2;
  return need <= 640 ? 640 : need <= 960 ? 960 : need <= 1280 ? 1280 : 0;
};
export function heroArt(t, lazy) {
  const wide = t.background ? (LITE ? t.background : t.background.replace("/medium/", "/large/")) : null;
  const tall = t.poster || null;
  if (!wide && !tall) return "";
  // After the big background: the normal size, the server's other wide pictures, then the poster. Under it all the poster blurred, put in
  // only once every picture failed (see cardArt)
  const alts = [t.background, ...(t.banners || [])].filter((u, i, a) => u && u !== wide && a.indexOf(u) === i).map((u) => img(u, 0, HW()));
  if (wide && tall) alts.push(img(tall, 0, 640));
  const under = tall ? `<div class="ph ph-art hero-ph" style="--h:${hue(t.name || "")}" data-poster="${esc(img(tall, 0, 342))}"></div>` : "";
  return `${under}<picture>${tall && wide ? `<source media="(max-width: 760px) and (orientation: portrait)" srcset="${img(tall, 0, 640)}">` : ""}<img ${lazy ? 'loading="lazy"' : ""} decoding="async" src="${img(wide || tall, 0, HW())}" ${alts.length ? `data-alts="${esc(alts.join("|"))}"` : ""} alt="" data-fallback="hide" class="art-img${!wide ? " tall" : ""}"></picture>`;
}

// One slide of the home hero, always a featured title. What you are part way through lives in the Continue Watching row, not up here
const HERO_MS = 6500;
function heroSlide(t, i) {
  const tab = i ? 'tabindex="-1"' : "";
  const link = t.external ? extHref(t) : `#/title/${t.id}`;
  return `<div class="hero-slide ${i === 0 ? "on" : ""}" data-i="${i}" ${i ? 'aria-hidden="true"' : ""}>
      <div class="hero-bg ${t.poster ? "has-tall" : ""}">${heroArt(t, i > 0)}</div>
      <div class="hero-content">
        ${t.logo ? `<img class="hero-logo" src="${img(t.logo, 1, LW())}" alt="${esc(t.name)}" data-fallback="text">` : `<h1 class="hero-name">${esc(t.name)}</h1>`}
        <div class="hero-meta">${metaLine(t).map((m, j) => `<span class="${j ? "dot-sep" : ""}">${esc(m)}</span>`).join("")}</div>
        ${t.description ? `<p class="hero-desc">${esc(t.description)}</p>` : ""}
        <div class="actions">
          <button class="btn primary" data-heroplay="${esc(t.id || "")}" ${t.external ? `data-heroext="${esc(t.ext)}"` : ""} ${tab}>${ic("play")} Play</button>
          <a class="btn secondary glass-btn-lg" href="${link}" ${tab}>More Info</a>
        </div>
      </div></div>`;
}

// Rotating hero, slow crossfade every 9 seconds, stops when you hover or focus it
function startHero(n) {
  clearInterval(S.HERO_T);
  if (n < 2) return;
  let i = 0, paused = false;
  const hero = $("#hero");
  // On tvs only the slide showing (and the one fading out) keep there big picture, five full width pictures
  // stacked up for the crossfade was a lot of memory for a fire tv
  const pics = (j) => $$(".hero-slide", hero)[j] ? $$(".hero-bg img, .hero-bg source", $$(".hero-slide", hero)[j]) : [];
  const park = (j) => pics(j).forEach((el) => { const a = el.tagName === "SOURCE" ? "srcset" : "src"; if (el.getAttribute(a) && !el.dataset.hsrc) { el.dataset.hsrc = el.getAttribute(a); el.setAttribute(a, el.tagName === "SOURCE" ? "" : BLANK); } });
  const wake = (j) => pics(j).forEach((el) => { const a = el.tagName === "SOURCE" ? "srcset" : "src"; if (el.dataset.hsrc) { el.setAttribute(a, el.dataset.hsrc); delete el.dataset.hsrc; } });
  if (LITE) for (let j = 1; j < n; j++) park(j);
  const show = (k) => {
    const prev = i;
    i = (k + n) % n;
    if (LITE) { wake(i); setTimeout(() => { for (let j = 0; j < n; j++) if (j !== i) park(j); }, 1600); }
    $$(".hero-slide", hero).forEach((s, j) => {
      s.classList.toggle("on", j === i);
      s.setAttribute("aria-hidden", j !== i);
      $$("a,button", s).forEach((b) => (j === i ? b.removeAttribute("tabindex") : b.setAttribute("tabindex", "-1")));
    });
    $$("[data-dot]", hero).forEach((d, j) => d.setAttribute("aria-selected", j === i));
  };
  const restart = () => {
    clearInterval(S.HERO_T);
    if (reduceMotion()) return;
    S.HERO_T = setInterval(() => { if (!paused && !document.hidden && $("#hero")) show(i + 1); else if (!$("#hero")) clearInterval(S.HERO_T); }, HERO_MS);
  };
  $$("[data-dot]", hero).forEach((d) => (d.onclick = () => { show(Number(d.dataset.dot)); restart(); }));
  // Keeps rotating like apple tv, only stops while a button in it has keyboard focus
  hero.addEventListener("focusin", () => { paused = true; hero.classList.add("paused"); });
  hero.addEventListener("focusout", () => { paused = false; hero.classList.remove("paused"); });
  hero.style.setProperty("--hero-ms", `${HERO_MS}ms`);
  restart();
}

async function pollHomeSync() {
  S.SYNC = await api("/api/admin/sync");
  updateSyncChip();
  const el = null;
  if (!el) return;
  const c = S.SYNC.current;
  if (!c) { el.hidden = true; return; }
  const pct = c.total ? c.bytes / c.total : 0;
  el.hidden = false;
  el.innerHTML = `${S.SYNC.poster ? `<img src="${img(S.SYNC.poster, 0, 342)}" alt="" data-fallback="hide">` : ""}
      <div class="grow"><div class="lbl">Downloading to your Storage Box</div>
      <div class="nm">${esc(c.title || c.name)}${c.episode != null ? ` ${esc(epLabel(c.season, c.episode))}` : ""}</div>
      <div class="progress thin"><i style="width:${pct * 100}%"></i></div>
      <div class="lbl">${Math.floor(pct * 100)}% · ${rate(c.speed)}</div></div>`;
}

  // the season last picked by hand on a title page, see pageTitle
// Picks what Play should start, the first unfinished episode or the movie
export function nextUp(t) {
  const files = t.files;
  if (!files.length) return null;
  if (t.kind === "series") {
    // Every episode in order, the Library's and the ones only the addons have (a season that isnt saved yet), so an episode watched from
    // the addons counts as where you are too. Before only Library episodes did, and Play kept going back to the first addon episode
    const asEp = (x) => ({ id: null, addon: x.video_id, season: x.season, episode: x.episode, ep_name: x.ep_name, watched: !!x.watched, progress: x.progress || null, last: x.last || null, badges: [] });
    const key = (x) => [x.season ?? 0, x.episode ?? 0];
    const all = files.concat((t.future || []).map(asEp));
    all.sort((a, b) => { const [as, ae] = key(a), [bs, be] = key(b); return as - bs || ae - be || (a.id ? 0 : 1) - (b.id ? 0 : 1); });
    // The episode you are on: the one played last. Part way through it is that one, finished it is the next one after it (also into the next season),
    // never the oldest half watched one, and never the first unwatched one when you skipped around
    const touched = all.filter((f) => f.last);
    if (touched.length) {
      const last = touched.reduce((a, b) => (b.last > a.last ? b : a));
      if (!last.watched) return last;
      const after = all.slice(all.indexOf(last) + 1).find((f) => !f.watched);
      if (after) return after;
      return files.find((f) => !f.watched) || (last.id ? last : files[0]);
    }
    return files.find((f) => !f.watched) || files[0];
  }
  // A film with more than one copy: the one played last, so Resume carries on in the copy you were watching
  const played = files.filter((f) => f.last && !f.watched);
  return played.length ? played.reduce((a, b) => (b.last > a.last ? b : a)) : files[0];
}

export function start_home() {
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-goback]")) return;
    history.length > 1 ? history.back() : (location.hash = "#/home");
  });
}
